import { createRequire } from "node:module";
import path from "node:path";

export interface OrderTimestampPlan {
  externalId: string;
  createdAtIso: string;
}

export interface LoyaltyTxTimestampPlan {
  eventId: string;
  createdAtIso: string;
  expiresAtIso?: string;
}

export interface ConversionTimestampPlan {
  conversionEventId: string;
  convertedAtIso: string;
}

export interface PostprocessPlan {
  backdateDays: number;
  cohortStartIso: string;
  orders: OrderTimestampPlan[];
  loyaltyTxsByEventId: LoyaltyTxTimestampPlan[];
  standaloneRedemptionsByKey: { idempotencyKey: string; createdAtIso: string }[];
  conversions: ConversionTimestampPlan[];
  customerIds: string[];
}

export async function runPostprocess(plan: PostprocessPlan): Promise<{
  customersUpdated: number;
  ordersBackdated: number;
  redemptionsBackdated: number;
  loyaltyTxBackdated: number;
}> {
  const dbUrl = process.env["DATABASE_URL"];
  if (!dbUrl) throw new Error("DATABASE_URL is required for postprocess");

  const req = createRequire(path.resolve("/app/apps/web/package.json"));
  const { Pool } = req("pg") as {
    Pool: new (opts: { connectionString: string }) => {
      connect: () => Promise<{
        query: (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null; rows: unknown[] }>;
        release: () => void;
      }>;
      end: () => Promise<void>;
    };
  };

  const pool = new Pool({ connectionString: dbUrl });
  const pgClient = await pool.connect();

  let ordersBackdated = 0;
  let redemptionsBackdated = 0;
  let loyaltyTxBackdated = 0;
  let customersUpdated = 0;

  try {
    await pgClient.query("BEGIN");

    if (plan.backdateDays > 0) {
      // 1. Backdate customers, campaigns, vouchers, loyalty members, referral codes to cohortStart
      if (plan.customerIds.length > 0) {
        await pgClient.query(
          `UPDATE "customer"
           SET created_at = LEAST(created_at, $1::timestamptz),
               updated_at = GREATEST(LEAST(updated_at, $1::timestamptz), $1::timestamptz)
           WHERE id = ANY($2::uuid[])`,
          [plan.cohortStartIso, plan.customerIds],
        );
        await pgClient.query(
          `UPDATE loyalty_member
           SET enrolled_at = LEAST(enrolled_at, $1::timestamptz),
               created_at = LEAST(created_at, $1::timestamptz)
           WHERE customer_id = ANY($2::uuid[])`,
          [plan.cohortStartIso, plan.customerIds],
        );
      }

      // Initial CREDIT gift_card_transaction timestamps
      await pgClient.query(
        `UPDATE gift_card_transaction g
         SET created_at = LEAST(g.created_at, $1::timestamptz)
         FROM voucher v
         WHERE g.voucher_id = v.id
           AND g.reason = 'CREDIT'
           AND (v.metadata->>'seedKey') IS NOT NULL`,
        [plan.cohortStartIso],
      );

      // 2. Backdate orders & attached redemptions + gift_card_transaction REDEMPTION rows + events
      for (const ord of plan.orders) {
        const res = await pgClient.query(
          `UPDATE "order"
           SET created_at = $1::timestamptz, updated_at = $1::timestamptz
           WHERE external_id = $2 AND deleted_at IS NULL
           RETURNING id`,
          [ord.createdAtIso, ord.externalId],
        );
        ordersBackdated += res.rowCount ?? 0;

        const orderRow = res.rows[0] as { id: string } | undefined;
        if (orderRow) {
          const rRes = await pgClient.query(
            `UPDATE redemption
             SET created_at = $1::timestamptz + interval '2 minutes'
             WHERE order_id = $2
             RETURNING id`,
            [ord.createdAtIso, orderRow.id],
          );
          redemptionsBackdated += rRes.rowCount ?? 0;

          await pgClient.query(
            `UPDATE gift_card_transaction g
             SET created_at = r.created_at
             FROM redemption r
             WHERE g.redemption_id = r.id AND r.order_id = $1`,
            [orderRow.id],
          );

          await pgClient.query(
            `UPDATE event
             SET created_at = $1::timestamptz + interval '2 minutes'
             WHERE payload->>'orderId' = $2`,
            [ord.createdAtIso, orderRow.id],
          );
        }
      }

      // 3. Backdate standalone failure redemptions (no order_id)
      for (const item of plan.standaloneRedemptionsByKey) {
        const rRes = await pgClient.query(
          `UPDATE redemption
           SET created_at = $1::timestamptz
           WHERE idempotency_key = $2 AND order_id IS NULL`,
          [item.createdAtIso, item.idempotencyKey],
        );
        redemptionsBackdated += rRes.rowCount ?? 0;
      }

      // 4. Backdate loyalty transactions by event_id / note
      for (const txPlan of plan.loyaltyTxsByEventId) {
        const lRes = await pgClient.query(
          `UPDATE loyalty_transaction
           SET created_at = $1::timestamptz,
               expires_at = COALESCE($2::timestamptz, expires_at)
           WHERE event_id = $3 OR note LIKE $4`,
          [
            txPlan.createdAtIso,
            txPlan.expiresAtIso ?? null,
            txPlan.eventId,
            `%[${txPlan.eventId}]%`,
          ],
        );
        loyaltyTxBackdated += lRes.rowCount ?? 0;
      }

      // 5. Backdate referral conversions
      for (const conv of plan.conversions) {
        await pgClient.query(
          `UPDATE referral_conversion
           SET converted_at = $1::timestamptz,
               created_at = $1::timestamptz,
               updated_at = $1::timestamptz
           WHERE conversion_event_id = $2`,
          [conv.convertedAtIso, conv.conversionEventId],
        );
      }

    }

    // 6. Recompute customer.summary cleanly from actual orders & redemptions (always runs!)
    if (plan.customerIds.length > 0) {
      const sumRes = await pgClient.query(
        `UPDATE customer c
         SET summary = jsonb_strip_nulls(jsonb_build_object(
           'totalSpent', COALESCE((
             SELECT SUM(GREATEST(o.amount - o.discount_amount, 0))::int
             FROM "order" o
             WHERE o.customer_id = c.id
               AND o.deleted_at IS NULL
               AND o.status IN ('PAID', 'FULFILLED')
           ), 0),
           'redemptionCount', COALESCE((
             SELECT COUNT(*)::int
             FROM redemption r
             WHERE r.customer_id = c.id
               AND r.result = 'SUCCESS'
           ), 0),
           'lastRedeemedAt', (
             SELECT to_char(MAX(r.created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
             FROM redemption r
             WHERE r.customer_id = c.id
               AND r.result = 'SUCCESS'
           )
         )),
         updated_at = NOW()
         WHERE c.id = ANY($1::uuid[]) AND c.deleted_at IS NULL`,
        [plan.customerIds],
      );
      customersUpdated = sumRes.rowCount ?? 0;
    }

    await pgClient.query("COMMIT");
    return {
      customersUpdated,
      ordersBackdated,
      redemptionsBackdated,
      loyaltyTxBackdated,
    };
  } catch (err) {
    await pgClient.query("ROLLBACK");
    throw err;
  } finally {
    pgClient.release();
    await pool.end();
  }
}
