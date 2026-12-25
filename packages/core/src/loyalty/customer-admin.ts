import { eq, desc, and, isNull, sql } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";

export type AdjustmentReason = "COMPENSATION" | "CASHIER_ERROR" | "PROMO" | "OTHER";

export type CustomerAdminFailureCode =
  | "member_not_found"
  | "customer_not_found"
  | "insufficient_balance"
  | "comment_required"
  | "validation_error";

export type CustomerAdminResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: CustomerAdminFailureCode; message: string };

// ---------------------------------------------------------------------------
// Заморозка / разморозка
// ---------------------------------------------------------------------------

/**
 * Замораживает или размораживает участника программы лояльности.
 * Идемпотентно: повторный вызов с тем же значением ничего не меняет и
 * возвращает ok. Строка участника блокируется (SELECT ... FOR UPDATE).
 */
export async function setMemberFrozen(
  db: Db,
  input: { memberId: string; frozen: boolean },
): Promise<CustomerAdminResult<{ memberId: string; isFrozen: boolean }>> {
  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: schema.loyaltyMember.id, isFrozen: schema.loyaltyMember.isFrozen })
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, input.memberId))
      .limit(1)
      .for("update");
    if (!member) {
      return { ok: false as const, code: "member_not_found" as const, message: "Участник не найден" };
    }
    if (member.isFrozen !== input.frozen) {
      await tx
        .update(schema.loyaltyMember)
        .set({ isFrozen: input.frozen, updatedAt: new Date() })
        .where(eq(schema.loyaltyMember.id, member.id));
    }
    return { ok: true as const, memberId: member.id, isFrozen: input.frozen };
  });
}

// ---------------------------------------------------------------------------
// Ручная корректировка баланса
// ---------------------------------------------------------------------------

export interface AdjustMemberBalanceInput {
  memberId: string;
  /** Целое, не 0. Плюс — начисление, минус — списание. */
  delta: number;
  reason: AdjustmentReason;
  /** Обязателен (непустой после trim) при reason = OTHER. */
  comment?: string;
}

/**
 * Ручная корректировка баланса из экрана «Клиенты» (одна транзакция БД,
 * SELECT ... FOR UPDATE по участнику).
 *
 * - delta — ненулевое целое; итоговый баланс не может стать ниже 0
 *   (иначе "insufficient_balance"). Пересечение нуля вниз запрещено целиком.
 * - reason = OTHER требует непустой комментарий ("comment_required").
 * - Пишет loyalty_transaction (reason "ADJUSTMENT", adjustmentReason, note = comment)
 *   и обновляет member.balance.
 * - lifetimePoints и уровни (tier) НЕ изменяются: корректировка не считается
 *   покупательской активностью.
 * - Работает и для замороженного участника (заморозка блокирует только POS-операции).
 */
export async function adjustMemberBalance(
  db: Db,
  input: AdjustMemberBalanceInput,
): Promise<CustomerAdminResult<{ transactionId: string; balance: number }>> {
  if (!Number.isInteger(input.delta) || input.delta === 0) {
    return {
      ok: false,
      code: "validation_error",
      message: "Сумма корректировки должна быть целым числом, не равным нулю",
    };
  }
  const comment = input.comment?.trim() ?? "";
  if (input.reason === "OTHER" && comment === "") {
    return {
      ok: false,
      code: "comment_required",
      message: "Для причины «Другое» комментарий обязателен",
    };
  }

  return db.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: schema.loyaltyMember.id, balance: schema.loyaltyMember.balance })
      .from(schema.loyaltyMember)
      .where(eq(schema.loyaltyMember.id, input.memberId))
      .limit(1)
      .for("update");
    if (!member) {
      return { ok: false as const, code: "member_not_found" as const, message: "Участник не найден" };
    }
    const newBalance = member.balance + input.delta;
    if (newBalance < 0) {
      return {
        ok: false as const,
        code: "insufficient_balance" as const,
        message: `Недостаточно бонусов: на балансе ${String(member.balance)}, списание ${String(-input.delta)}`,
      };
    }
    const [txRow] = await tx
      .insert(schema.loyaltyTransaction)
      .values({
        memberId: member.id,
        delta: input.delta,
        balanceAfter: newBalance,
        reason: "ADJUSTMENT",
        adjustmentReason: input.reason,
        note: comment === "" ? null : comment,
      })
      .returning({ id: schema.loyaltyTransaction.id });
    if (!txRow) throw new Error("customer-admin adjust insert failed");
    await tx
      .update(schema.loyaltyMember)
      .set({ balance: newBalance, updatedAt: new Date() })
      .where(eq(schema.loyaltyMember.id, member.id));
    return { ok: true as const, transactionId: txRow.id, balance: newBalance };
  });
}

// ---------------------------------------------------------------------------
// Список и карточка клиента
// ---------------------------------------------------------------------------

export interface AdminCustomerItem {
  customerId: string;
  memberId: string | null;
  name: string | null;
  phone: string | null;
  balance: number;
  lifetimePoints: number;
  isFrozen: boolean;
  createdAt: Date;
}

export interface AdminCustomerReceipt {
  orderId: string;
  receiptId: string | null;
  amount: number;
  discountAmount: number;
  status: string;
  createdAt: Date;
}

export interface AdminCustomerTransaction {
  id: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  adjustmentReason: AdjustmentReason | null;
  note: string | null;
  createdAt: Date;
}

export interface ParsedCustomerSearch {
  /** Только цифры из строки поиска ("" — цифр нет). */
  digits: string;
  /** Шаблон ILIKE по имени с экранированными % и _ (null — поиска по имени нет). */
  namePattern: string | null;
}

/** Разбор строки поиска. Чистая функция. */
export function parseCustomerSearch(search: string | undefined): ParsedCustomerSearch {
  const raw = (search ?? "").trim();
  if (raw === "") return { digits: "", namePattern: null };
  const digits = raw.replace(/\D/g, "");
  if (digits !== "") return { digits, namePattern: null };
  const escaped = raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return { digits: "", namePattern: `%${escaped}%` };
}

function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  const rows = (res as { rows?: T[] } | null)?.rows;
  return rows ?? [];
}

interface RawCustomerRow {
  customer_id: string;
  member_id: string | null;
  name: string | null;
  phone: string | null;
  balance: number | string | null;
  lifetime_points: number | string | null;
  is_frozen: boolean | null;
  created_at: Date | string;
}

function toItem(r: RawCustomerRow): AdminCustomerItem {
  return {
    customerId: r.customer_id,
    memberId: r.member_id,
    name: r.name,
    phone: r.phone,
    balance: Number(r.balance ?? 0),
    lifetimePoints: Number(r.lifetime_points ?? 0),
    isFrozen: r.is_frozen ?? false,
    createdAt: new Date(r.created_at),
  };
}

// Агрегат по участникам: несколько программ -> баланс суммируется, isFrozen = bool_or,
// memberId — участник с самым ранним enrolledAt.
const MEMBER_AGG = sql`
  SELECT m.customer_id,
         SUM(m.balance)::int AS balance,
         SUM(m.lifetime_points)::int AS lifetime_points,
         bool_or(m.is_frozen) AS is_frozen,
         (array_agg(m.id ORDER BY m.enrolled_at ASC, m.id ASC))[1] AS member_id
  FROM loyalty_member m
  GROUP BY m.customer_id`;

export async function listAdminCustomers(
  db: Db,
  opts: { search?: string; page: number; limit: number },
): Promise<{ items: AdminCustomerItem[]; total: number; page: number; limit: number }> {
  const { digits, namePattern } = parseCustomerSearch(opts.search);
  const filter = digits
    ? sql`AND regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') LIKE ${`%${digits}%`}`
    : namePattern
      ? sql`AND c.name ILIKE ${namePattern} ESCAPE '\\'`
      : sql``;
  const offset = (opts.page - 1) * opts.limit;

  const [listRes, countRes] = await Promise.all([
    db.execute(sql`
      WITH agg AS (${MEMBER_AGG})
      SELECT c.id AS customer_id, a.member_id, c.name, c.phone, a.balance,
             a.lifetime_points, a.is_frozen, c.created_at
      FROM customer c
      LEFT JOIN agg a ON a.customer_id = c.id
      WHERE c.deleted_at IS NULL ${filter}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ${opts.limit} OFFSET ${offset}`),
    db.execute(sql`
      SELECT count(*)::int AS total FROM customer c
      WHERE c.deleted_at IS NULL ${filter}`),
  ]);
  const total = Number(rowsOf<{ total: number | string }>(countRes)[0]?.total ?? 0);
  return {
    items: rowsOf<RawCustomerRow>(listRes).map(toItem),
    total,
    page: opts.page,
    limit: opts.limit,
  };
}

export async function getAdminCustomerDetail(
  db: Db,
  customerId: string,
): Promise<
  CustomerAdminResult<{
    customer: AdminCustomerItem;
    receipts: AdminCustomerReceipt[];
    transactions: AdminCustomerTransaction[];
  }>
> {
  const res = await db.execute(sql`
    WITH agg AS (${MEMBER_AGG})
    SELECT c.id AS customer_id, a.member_id, c.name, c.phone, a.balance,
           a.lifetime_points, a.is_frozen, c.created_at
    FROM customer c
    LEFT JOIN agg a ON a.customer_id = c.id
    WHERE c.deleted_at IS NULL AND c.id = ${customerId}
    LIMIT 1`);
  const row = rowsOf<RawCustomerRow>(res)[0];
  if (!row) {
    return { ok: false, code: "customer_not_found", message: "Клиент не найден" };
  }

  const o = schema.order;
  const t = schema.loyaltyTransaction;
  const m = schema.loyaltyMember;
  const [receiptRows, txRows] = await Promise.all([
    db
      .select({
        orderId: o.id,
        receiptId: o.externalId,
        amount: o.amount,
        discountAmount: o.discountAmount,
        status: o.status,
        createdAt: o.createdAt,
      })
      .from(o)
      .where(and(eq(o.customerId, customerId), isNull(o.deletedAt)))
      .orderBy(desc(o.createdAt))
      .limit(50),
    db
      .select({
        id: t.id,
        delta: t.delta,
        balanceAfter: t.balanceAfter,
        reason: t.reason,
        adjustmentReason: t.adjustmentReason,
        note: t.note,
        createdAt: t.createdAt,
      })
      .from(t)
      .innerJoin(m, eq(m.id, t.memberId))
      .where(eq(m.customerId, customerId))
      .orderBy(desc(t.createdAt))
      .limit(50),
  ]);

  return { ok: true, customer: toItem(row), receipts: receiptRows, transactions: txRows };
}
