import { ORPCError, implement } from "@orpc/server";
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { schema, type Db } from "@offerkit/db";
import { contract } from "@offerkit/contract/router";
import { normalizeKzPhone, tryNormalizeKzPhone } from "@offerkit/core/phone";
import { otpService } from "@offerkit/core/otp";
import { createWhatsAppNotificationDispatcher } from "@offerkit/core/whatsapp";
import {
  allocateRedemptionFifo,
  calculateItemizedCashback,
  calculateItemizedCashbackRevoke,
  calculatePosOrderDiscountAndCashback,
  calculatePosOrderRefund,
  checkAndMaybeSendBudgetAlert,
  computeMaxDiscountForMinMargin,
  DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS,
  DEFAULT_POS_CASHBACK_RATE,
  evaluateMemberTierUpgrade,
  getOrCreateDefaultTiers,
  getTierEarnRateBps,
  isMarginGroupCode,
  MARGIN_GROUP_DEFINITIONS,
  reconcilePosShift,
  resolveEffectiveMarginGroup,
  reverseAllocationsForTransaction,
  type RefundItemBreakdownEntry,
} from "@offerkit/core/loyalty";
import type { RequestContext } from "@/server/context";
import { db } from "@/lib/db";
import { requireSession } from "@/server/middleware/auth";
import { requireOwner } from "@/server/middleware/owner";
import { ipFromHeaders } from "@/server/middleware/audit";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const os = implement(contract).$context<RequestContext>();

// Вспомогательная функция для получения или создания программы лояльности по умолчанию
async function getOrCreateDefaultLoyaltyProgram(tx: Tx) {
  let program = await tx.query.loyaltyProgram.findFirst({
    where: isNull(schema.loyaltyProgram.deletedAt),
  });

  if (!program) {
    let camp = await tx.query.campaign.findFirst({
      where: and(
        eq(schema.campaign.type, "LOYALTY_PROGRAM"),
        isNull(schema.campaign.deletedAt),
      ),
    });

    if (!camp) {
      const [newCamp] = await tx
        .insert(schema.campaign)
        .values({
          name: "Программа лояльности Домашний Доктор",
          type: "LOYALTY_PROGRAM",
          status: "active",
          currency: "KZT",
          timezone: "Asia/Almaty",
        })
        .returning();
      camp = newCamp;
    }

    if (!camp) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Failed to ensure default campaign",
      });
    }

    const [newProg] = await tx
      .insert(schema.loyaltyProgram)
      .values({
        campaignId: camp.id,
        pointsExpiryDays: null,
        metadata: { isDefault: true },
      })
      .onConflictDoNothing()
      .returning();

    program =
      newProg ??
      (await tx.query.loyaltyProgram.findFirst({
        where: isNull(schema.loyaltyProgram.deletedAt),
      }));

    if (!program) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Failed to ensure active loyalty program",
      });
    }
  }

  return program;
}

// Вспомогательная функция для получения или создания участника программы лояльности
async function getOrCreateLoyaltyMember(
  tx: Tx,
  customerId: string,
  programId: string,
) {
  let member = await tx.query.loyaltyMember.findFirst({
    where: and(
      eq(schema.loyaltyMember.customerId, customerId),
      eq(schema.loyaltyMember.programId, programId),
    ),
  });

  if (!member) {
    const [newMember] = await tx
      .insert(schema.loyaltyMember)
      .values({
        customerId,
        programId,
        balance: 0,
        lifetimePoints: 0,
        isFrozen: false,
      })
      .onConflictDoNothing()
      .returning();

    member =
      newMember ??
      (await tx.query.loyaltyMember.findFirst({
        where: and(
          eq(schema.loyaltyMember.customerId, customerId),
          eq(schema.loyaltyMember.programId, programId),
        ),
      }));

    if (!member) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Failed to find or create loyalty member",
      });
    }
  }

  return member;
}

// Загрузка настроек маржинальных групп, минимального порога начисления бонусов
// и минимальной допустимой валовой маржи при списании бонусов (Этап 24)
async function loadMarginSettings(tx: Tx): Promise<{
  multiplierBpsByGroup: Record<schema.MarginGroupCode, number>;
  minEarnOrderAmountCents: number;
  minMarginPercentBps: number;
}> {
  const multiplierBpsByGroup: Record<schema.MarginGroupCode, number> = {
    A: MARGIN_GROUP_DEFINITIONS.A.multiplierBps,
    B: MARGIN_GROUP_DEFINITIONS.B.multiplierBps,
    C: MARGIN_GROUP_DEFINITIONS.C.multiplierBps,
    D: MARGIN_GROUP_DEFINITIONS.D.multiplierBps,
  };

  const [groupRows, settingRows] = await Promise.all([
    tx.select().from(schema.marginGroup),
    tx
      .select({
        minEarnOrderAmountCents: schema.workspaceSetting.minEarnOrderAmountCents,
        minMarginPercentBps: schema.workspaceSetting.minMarginPercentBps,
      })
      .from(schema.workspaceSetting)
      .where(eq(schema.workspaceSetting.id, schema.WORKSPACE_SETTING_ID))
      .limit(1),
  ]);

  for (const row of groupRows) {
    if (isMarginGroupCode(row.code)) {
      multiplierBpsByGroup[row.code] = row.multiplierBps;
    }
  }

  const minEarnOrderAmountCents =
    settingRows[0]?.minEarnOrderAmountCents ?? DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS;
  const minMarginPercentBps = settingRows[0]?.minMarginPercentBps ?? 1000;

  return {
    multiplierBpsByGroup,
    minEarnOrderAmountCents,
    minMarginPercentBps,
  };
}

// Загрузка уровня клиента (для ставки кешбэка) и лимита списания бонусов/TTL из настроек рабочего пространства
async function loadTierAndRedemptionSettings(
  tx: Tx,
  programId: string,
  member: { currentTierId: string | null },
): Promise<{ cashbackRate: number; maxDiscountPercent: number; bonusTtlDays: number }> {
  const [tiers, settingRows] = await Promise.all([
    getOrCreateDefaultTiers(tx, programId),
    tx
      .select({
        maxRedemptionPercentBps: schema.workspaceSetting.maxRedemptionPercentBps,
        bonusTtlDays: schema.workspaceSetting.bonusTtlDays,
      })
      .from(schema.workspaceSetting)
      .where(eq(schema.workspaceSetting.id, schema.WORKSPACE_SETTING_ID))
      .limit(1),
  ]);

  const tier =
    (member.currentTierId
      ? tiers.find((t) => t.id === member.currentTierId)
      : undefined) ?? tiers[0];

  const cashbackRate = tier ? getTierEarnRateBps(tier) / 10000 : DEFAULT_POS_CASHBACK_RATE;
  const maxRedemptionPercentBps = settingRows[0]?.maxRedemptionPercentBps ?? 1500;
  const bonusTtlDays = settingRows[0]?.bonusTtlDays ?? 180;

  return {
    cashbackRate,
    maxDiscountPercent: maxRedemptionPercentBps / 10000,
    bonusTtlDays,
  };
}

// Обогащение позиций чека маржинальными группами из каталога pos_product
async function enrichItemsWithMarginGroups(
  tx: Tx,
  items: Array<{ sku?: string; name: string; quantity: number; priceCents: number }>,
) {
  if (!items || items.length === 0) {
    return [];
  }

  const skus = Array.from(
    new Set(
      items
        .map((i) => i.sku?.trim())
        .filter((s): s is string => Boolean(s)),
    ),
  );

  const productBySku = new Map<
    string,
    { marginGroup: string; category: string | null; costCents: number | null }
  >();

  if (skus.length > 0) {
    const products = await tx
      .select({
        sku: schema.posProduct.sku,
        marginGroup: schema.posProduct.marginGroup,
        category: schema.posProduct.category,
        costCents: schema.posProduct.costCents,
      })
      .from(schema.posProduct)
      .where(
        and(
          inArray(schema.posProduct.sku, skus),
          isNull(schema.posProduct.deletedAt),
        ),
      );

    for (const p of products) {
      productBySku.set(p.sku, {
        marginGroup: p.marginGroup,
        category: p.category,
        costCents: p.costCents,
      });
    }
  }

  return items.map((item) => {
    const sku = item.sku?.trim() || undefined;
    const matched = sku ? productBySku.get(sku) : undefined;
    const marginGroup = resolveEffectiveMarginGroup({
      assignedGroup: matched?.marginGroup,
      category: matched?.category,
      name: item.name,
    });

    return {
      ...(sku ? { sku } : {}),
      name: item.name,
      quantity: item.quantity,
      priceCents: item.priceCents,
      category: matched?.category ?? null,
      marginGroup,
      costCents: matched?.costCents ?? null,
    };
  });
}

const lookup = os.pos.lookup
  .use(requireSession)
  .handler(async ({ input }) => {
    const normalizedPhone = tryNormalizeKzPhone(input.phone);
    if (!normalizedPhone) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Invalid Kazakhstan phone number format",
      });
    }

    return await db().transaction(async (tx) => {
      // 1. Поиск активной программы лояльности или создание программы по умолчанию
      const program = await getOrCreateDefaultLoyaltyProgram(tx);

      // 2. Поиск существующего клиента по нормализованному номеру
      const existingCustomer = await tx.query.customer.findFirst({
        where: and(
          eq(schema.customer.phone, normalizedPhone),
          isNull(schema.customer.deletedAt),
        ),
      });

      if (existingCustomer) {
        const member = await getOrCreateLoyaltyMember(
          tx,
          existingCustomer.id,
          program.id,
        );

        return {
          customer: {
            id: existingCustomer.id,
            phone: existingCustomer.phone ?? normalizedPhone,
            name: existingCustomer.name ?? null,
            isNew: false,
          },
          loyalty: {
            memberId: member.id,
            balance: member.balance,
            lifetimePoints: member.lifetimePoints,
            isFrozen: member.isFrozen,
          },
        };
      }

      // 3. Создание нового клиента и привязка к программе лояльности
      const [newCustomer] = await tx
        .insert(schema.customer)
        .values({
          phone: normalizedPhone,
          metadata: { registeredVia: "POS_1C" },
        })
        .returning();

      if (!newCustomer) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to create customer",
        });
      }

      const member = await getOrCreateLoyaltyMember(
        tx,
        newCustomer.id,
        program.id,
      );

      return {
        customer: {
          id: newCustomer.id,
          phone: newCustomer.phone ?? normalizedPhone,
          name: newCustomer.name ?? null,
          isNew: true,
        },
        loyalty: {
          memberId: member.id,
          balance: member.balance,
          lifetimePoints: member.lifetimePoints,
          isFrozen: member.isFrozen,
        },
      };
    });
  });

const calculate = os.pos.calculate
  .use(requireSession)
  .handler(async ({ input }) => {
    const normalizedPhone = tryNormalizeKzPhone(input.phone);
    if (!normalizedPhone) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Invalid Kazakhstan phone number format",
      });
    }

    return await db().transaction(async (tx) => {
      // 1. Поиск активной программы лояльности или создание программы по умолчанию
      const program = await getOrCreateDefaultLoyaltyProgram(tx);

      // 2. Поиск существующего клиента по нормализованному номеру или авторегистрация нового
      let customer = await tx.query.customer.findFirst({
        where: and(
          eq(schema.customer.phone, normalizedPhone),
          isNull(schema.customer.deletedAt),
        ),
      });

      if (!customer) {
        const [newCustomer] = await tx
          .insert(schema.customer)
          .values({
            phone: normalizedPhone,
            metadata: { registeredVia: "POS_1C" },
          })
          .returning();

        if (!newCustomer) {
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: "Failed to create customer",
          });
        }
        customer = newCustomer;
      }

      // 3. Поиск или создание участника программы лояльности
      const member = await getOrCreateLoyaltyMember(
        tx,
        customer.id,
        program.id,
      );

      // 4. Загрузка настроек маржинальных групп, уровня клиента и лимита списания, обогащение позиций чека
      const [
        { multiplierBpsByGroup, minEarnOrderAmountCents, minMarginPercentBps },
        { cashbackRate, maxDiscountPercent },
        enrichedItems,
      ] = await Promise.all([
        loadMarginSettings(tx),
        loadTierAndRedemptionSettings(tx, program.id, member),
        enrichItemsWithMarginGroups(tx, input.items),
      ]);

      // 5. Расчет скидки и потоварного кешбэка через функцию лояльности
      // (с учетом защиты минимальной валовой маржи, Этап 24)
      const calculation = calculatePosOrderDiscountAndCashback({
        totalAmountCents: input.totalAmountCents,
        requestedDiscountCents: input.requestedDiscountCents,
        memberBalance: member.balance,
        isFrozen: member.isFrozen,
        items: enrichedItems,
        minEarnOrderAmountCents,
        multiplierBpsByGroup,
        cashbackRate,
        maxDiscountPercent,
        minMarginPercentBps,
      });

      // 6. Возврат типизированного результата
      return {
        customer: {
          id: customer.id,
          phone: customer.phone ?? normalizedPhone,
          name: customer.name ?? null,
        },
        loyalty: {
          memberId: member.id,
          balance: member.balance,
          isFrozen: member.isFrozen,
        },
        order: {
          totalAmountCents: input.totalAmountCents,
          maxDiscountCents: calculation.maxDiscountCents,
          appliedDiscountCents: calculation.appliedDiscountCents,
          payableAmountCents: calculation.payableAmountCents,
          projectedCashbackCents: calculation.projectedCashbackCents,
          cashbackRate: calculation.cashbackRate,
          minEarnOrderAmountCents: calculation.minEarnOrderAmountCents,
          belowMinEarnThreshold: calculation.belowMinEarnThreshold,
          itemBreakdown: calculation.itemBreakdown,
          marginProtectionMaxDiscountCents: calculation.marginProtection.marginKnown
            ? calculation.marginProtection.maxDiscountCents
            : undefined,
        },
      };
    });
  });

const commit = os.pos.commit
  .use(requireSession)
  .handler(async ({ input }) => {
    const normalizedPhone = tryNormalizeKzPhone(input.phone);
    if (!normalizedPhone) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Invalid Kazakhstan phone number format",
      });
    }

    const txResult = await db().transaction(async (tx) => {
      // 1. Поиск активной программы лояльности или создание программы по умолчанию
      const program = await getOrCreateDefaultLoyaltyProgram(tx);

      // 2. Поиск существующего клиента или создание нового
      let customer = await tx.query.customer.findFirst({
        where: and(
          eq(schema.customer.phone, normalizedPhone),
          isNull(schema.customer.deletedAt),
        ),
      });

      if (!customer) {
        const [newCustomer] = await tx
          .insert(schema.customer)
          .values({
            phone: normalizedPhone,
            metadata: { registeredVia: "POS_1C" },
          })
          .returning();

        if (!newCustomer) {
          throw new ORPCError("INTERNAL_SERVER_ERROR", {
            message: "Failed to create customer",
          });
        }
        customer = newCustomer;
      }

      // 3. Получение участника программы лояльности с блокировкой FOR UPDATE
      await getOrCreateLoyaltyMember(tx, customer.id, program.id);

      const [member] = await tx
        .select()
        .from(schema.loyaltyMember)
        .where(
          and(
            eq(schema.loyaltyMember.customerId, customer.id),
            eq(schema.loyaltyMember.programId, program.id),
          ),
        )
        .limit(1)
        .for("update");

      if (!member) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to lock loyalty member row",
        });
      }

      // 4. Проверка строгой идемпотентности под блокировкой строки участника:
      // проверяем, не был ли этот чек уже зафиксирован ранее другим запросом
      const existingOrder = await tx.query.order.findFirst({
        where: and(
          eq(schema.order.externalId, input.receiptId),
          isNull(schema.order.deletedAt),
        ),
      });

      if (existingOrder) {
        // Чек уже проведен: возвращаем сохраненные данные без повторного изменения баланса
        const meta = (existingOrder.metadata || {}) as Record<string, unknown>;
        const pointsDebited = Number(meta.pointsDebited ?? existingOrder.discountAmount);
        const pointsEarned = Number(meta.pointsEarned ?? 0);
        const balanceBefore = Number(meta.balanceBefore ?? member.balance);
        const balanceAfter = Number(meta.balanceAfter ?? member.balance);
        const payableAmountCents = Number(
          meta.payableAmountCents ?? (existingOrder.amount - existingOrder.discountAmount),
        );
        const cashbackRate = Number(meta.cashbackRate ?? DEFAULT_POS_CASHBACK_RATE);
        const committedAt = meta.committedAt
          ? new Date(meta.committedAt as string)
          : existingOrder.createdAt;
        const minEarnOrderAmountCents =
          typeof meta.minEarnOrderAmountCents === "number"
            ? meta.minEarnOrderAmountCents
            : undefined;
        const belowMinEarnThreshold =
          typeof meta.belowMinEarnThreshold === "boolean"
            ? meta.belowMinEarnThreshold
            : undefined;
        const itemBreakdown = Array.isArray(meta.itemBreakdown)
          ? (meta.itemBreakdown as Array<{
              sku: string | null;
              name: string;
              quantity: number;
              lineTotalCents: number;
              payableLineCents: number;
              marginGroup: schema.MarginGroupCode;
              multiplier: number;
              isExcluded: boolean;
              pointsEarned: number;
            }>)
          : undefined;

        const marginProtectionMaxDiscountCents =
          typeof meta.marginProtectionMaxDiscountCents === "number"
            ? meta.marginProtectionMaxDiscountCents
            : undefined;

        return {
          isIdempotent: true as const,
          tierUpgrade: null,
          hadPreviousTier: member.currentTierId !== null,
          response: {
            receiptId: input.receiptId,
            orderId: existingOrder.id,
            customer: {
              id: customer.id,
              phone: customer.phone ?? normalizedPhone,
              name: customer.name ?? null,
            },
            loyalty: {
              memberId: member.id,
              balanceBefore,
              balanceAfter,
              pointsDebited,
              pointsEarned,
            },
            order: {
              totalAmountCents: existingOrder.amount,
              discountCents: existingOrder.discountAmount,
              payableAmountCents,
              cashbackRate,
              ...(minEarnOrderAmountCents !== undefined ? { minEarnOrderAmountCents } : {}),
              ...(belowMinEarnThreshold !== undefined ? { belowMinEarnThreshold } : {}),
              ...(itemBreakdown !== undefined ? { itemBreakdown } : {}),
              ...(marginProtectionMaxDiscountCents !== undefined
                ? { marginProtectionMaxDiscountCents }
                : {}),
            },
            committedAt,
          },
        };
      }

      // 3б. Загрузка настроек маржинальных групп, уровня клиента и лимита списания/TTL
      const [
        { multiplierBpsByGroup, minEarnOrderAmountCents, minMarginPercentBps },
        { cashbackRate, maxDiscountPercent, bonusTtlDays },
        enrichedItems,
      ] = await Promise.all([
        loadMarginSettings(tx),
        loadTierAndRedemptionSettings(tx, program.id, member),
        enrichItemsWithMarginGroups(tx, input.items),
      ]);

      // Защита минимальной валовой маржи (Этап 24): вычисляем один раз для валидации и ответа
      const marginProtection = computeMaxDiscountForMinMargin({
        items: enrichedItems,
        totalAmountCents: input.totalAmountCents,
        minMarginPercentBps,
      });

      // 4. Валидация возможности списания бонусов
      const requestedDiscount = input.discountCents;

      if (requestedDiscount > 0) {
        if (member.isFrozen) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Member card is frozen; cannot redeem bonus points",
          });
        }

        const maxAllowedByDiscountPercent = Math.floor(
          input.totalAmountCents * maxDiscountPercent,
        );
        if (requestedDiscount > maxAllowedByDiscountPercent) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Discount exceeds maximum allowed ${maxDiscountPercent * 100}% limit (max: ${maxAllowedByDiscountPercent})`,
          });
        }

        if (requestedDiscount > member.balance) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Insufficient bonus balance (available: ${member.balance}, requested: ${requestedDiscount})`,
          });
        }

        if (
          marginProtection.marginKnown &&
          requestedDiscount > marginProtection.maxDiscountCents
        ) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Discount violates minimum gross margin protection (max: ${marginProtection.maxDiscountCents})`,
          });
        }
      }

      // 5. Расчет списания и потоварного начисления кешбэка с учетом маржинальных групп
      const pointsDebited = requestedDiscount;
      const payableAmountCents = Math.max(0, input.totalAmountCents - pointsDebited);
      // Бизнес-правило: ноль начислений при оплате бонусами (этап 23)
      const effectiveCashbackRate = pointsDebited > 0 ? 0 : cashbackRate;

      const cashbackCalc = calculateItemizedCashback({
        totalAmountCents: input.totalAmountCents,
        payableAmountCents,
        cashbackRate: effectiveCashbackRate,
        minEarnOrderAmountCents,
        multiplierBpsByGroup,
        items: enrichedItems,
      });

      const pointsEarned = cashbackCalc.pointsEarned;

      const balanceBefore = member.balance;
      const balanceAfter = balanceBefore - pointsDebited + pointsEarned;
      const newLifetime = member.lifetimePoints + pointsEarned;

      const now = new Date();

      // 6. Обновление баланса участника
      await tx
        .update(schema.loyaltyMember)
        .set({
          balance: balanceAfter,
          lifetimePoints: newLifetime,
          updatedAt: now,
        })
        .where(eq(schema.loyaltyMember.id, member.id));

      // 7. Фиксация транзакций лояльности
      let redeemTxId: string | null = null;
      if (pointsDebited > 0) {
        const [redeemTx] = await tx
          .insert(schema.loyaltyTransaction)
          .values({
            memberId: member.id,
            delta: -pointsDebited,
            balanceAfter: balanceBefore - pointsDebited,
            reason: "REDEEM",
            eventId: input.receiptId,
            note: `1C POS redeem for receipt #${input.receiptId}`,
          })
          .returning({ id: schema.loyaltyTransaction.id });
        redeemTxId = redeemTx?.id ?? null;

        if (redeemTxId) {
          // FIFO-распределение списания по старейшим EARN-партиям участника
          await allocateRedemptionFifo(tx, {
            memberId: member.id,
            amountCents: pointsDebited,
            consumingTransactionId: redeemTxId,
          });
        }
      }

      if (pointsEarned > 0) {
        await tx.insert(schema.loyaltyTransaction).values({
          memberId: member.id,
          delta: pointsEarned,
          balanceAfter,
          reason: "EARN",
          eventId: input.receiptId,
          note: `1C POS cashback for receipt #${input.receiptId}`,
          expiresAt: new Date(now.getTime() + bonusTtlDays * 24 * 60 * 60 * 1000),
        });
      }

      // Пересчёт уровня клиента после фиксации чека (только повышение)
      const hadPreviousTier = member.currentTierId !== null;
      const tierUpgrade = await evaluateMemberTierUpgrade(tx, member, program.id);

      // 8. Создание записи заказа
      const [createdOrder] = await tx
        .insert(schema.order)
        .values({
          externalId: input.receiptId,
          customerId: customer.id,
          amount: input.totalAmountCents,
          discountAmount: pointsDebited,
          currency: "KZT",
          status: "PAID",
          items: input.items.map((i) => ({
            sku: i.sku,
            name: i.name,
            quantity: i.quantity,
            unitPrice: i.priceCents,
          })),
          metadata: {
            receiptId: input.receiptId,
            pointsDebited,
            pointsEarned,
            balanceBefore,
            balanceAfter,
            payableAmountCents,
            cashierNote: input.cashierNote ?? null,
            cashbackRate,
            committedAt: now.toISOString(),
            shiftNumber: input.shiftNumber ?? null,
            minEarnOrderAmountCents: cashbackCalc.minEarnOrderAmountCents,
            belowMinEarnThreshold: cashbackCalc.belowMinEarnThreshold,
            itemBreakdown: cashbackCalc.itemBreakdown,
            redeemTransactionId: redeemTxId ?? null,
            marginProtectionMaxDiscountCents: marginProtection.marginKnown
              ? marginProtection.maxDiscountCents
              : null,
          },
        })
        .returning();

      if (!createdOrder) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to persist order record",
        });
      }

      // 9. Возврат типизированного ответа
      return {
        isIdempotent: false as const,
        tierUpgrade,
        hadPreviousTier,
        response: {
          receiptId: input.receiptId,
          orderId: createdOrder.id,
          customer: {
            id: customer.id,
            phone: customer.phone ?? normalizedPhone,
            name: customer.name ?? null,
          },
          loyalty: {
            memberId: member.id,
            balanceBefore,
            balanceAfter,
            pointsDebited,
            pointsEarned,
          },
          order: {
            totalAmountCents: input.totalAmountCents,
            discountCents: pointsDebited,
            payableAmountCents,
            cashbackRate,
            minEarnOrderAmountCents: cashbackCalc.minEarnOrderAmountCents,
            belowMinEarnThreshold: cashbackCalc.belowMinEarnThreshold,
            itemBreakdown: cashbackCalc.itemBreakdown,
            marginProtectionMaxDiscountCents: marginProtection.marginKnown
              ? marginProtection.maxDiscountCents
              : undefined,
          },
          committedAt: now,
        },
      };
    });

    // Неблокирующие WhatsApp-уведомления и проверка бюджета — строго вне транзакции БД
    if (!txResult.isIdempotent) {
      try {
        const dispatcher = createWhatsAppNotificationDispatcher();
        dispatcher.notifyReceipt(txResult.response.customer.phone, {
          customerName: txResult.response.customer.name ?? undefined,
          receiptNumber: txResult.response.receiptId,
          totalPaidKzt: txResult.response.order.payableAmountCents,
          discountKzt: txResult.response.loyalty.pointsDebited,
          earnedCashbackKzt: txResult.response.loyalty.pointsEarned,
          newBalanceKzt: txResult.response.loyalty.balanceAfter,
          cashbackRatePercent: Math.round(txResult.response.order.cashbackRate * 100),
        });

        if (txResult.tierUpgrade?.changed && txResult.hadPreviousTier) {
          dispatcher.notifyTierUpgradeAsync(txResult.response.customer.phone, {
            customerName: txResult.response.customer.name ?? undefined,
            tierName: txResult.tierUpgrade.tier.name,
            cashbackRatePercent: Math.round(
              getTierEarnRateBps(txResult.tierUpgrade.tier) / 100,
            ),
          });
        }

        void checkAndMaybeSendBudgetAlert(db(), dispatcher).catch(() => {});
      } catch {
        // Сбой WhatsApp-уведомлений никогда не должен ломать проведение чека на кассе
      }
    }

    return txResult.response;
  });

const refund = os.pos.refund
  .use(requireSession)
  .handler(async ({ input }) => {
    return await db().transaction(async (tx) => {
      // 1. Поиск исходного заказа по externalId = input.receiptId
      const order = await tx.query.order.findFirst({
        where: and(
          eq(schema.order.externalId, input.receiptId),
          isNull(schema.order.deletedAt),
        ),
      });

      if (!order) {
        throw new ORPCError("NOT_FOUND", {
          message: "Order with specified receiptId not found",
        });
      }

      // 2. Поиск клиента по order.customerId
      if (!order.customerId) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Order does not have an associated customer",
        });
      }

      const customer = await tx.query.customer.findFirst({
        where: and(
          eq(schema.customer.id, order.customerId),
          isNull(schema.customer.deletedAt),
        ),
      });

      if (!customer) {
        throw new ORPCError("NOT_FOUND", {
          message: "Customer for this order not found",
        });
      }

      // 3. Поиск программы лояльности по умолчанию
      const program = await getOrCreateDefaultLoyaltyProgram(tx);

      // 4. Поиск и блокировка записи участника программы лояльности через FOR UPDATE
      const [member] = await tx
        .select()
        .from(schema.loyaltyMember)
        .where(
          and(
            eq(schema.loyaltyMember.customerId, customer.id),
            eq(schema.loyaltyMember.programId, program.id),
          ),
        )
        .limit(1)
        .for("update");

      if (!member) {
        throw new ORPCError("NOT_FOUND", {
          message: "Loyalty member not found",
        });
      }

      // 5. Проверка идемпотентности возврата:
      // В order.metadata хранится список refunds: Array<{ refundReceiptId: string, ... }>
      const meta = (order.metadata || {}) as Record<string, unknown>;
      const refunds = (Array.isArray(meta.refunds) ? meta.refunds : []) as Array<{
        refundReceiptId: string;
        returnAmountCents: number;
        refundCashAmountCents?: number;
        pointsRestored: number;
        pointsRevoked: number;
        isFullRefund?: boolean;
        remainingOrderAmountCents?: number;
        balanceBefore?: number;
        balanceAfter?: number;
        refundedAt?: string;
        cashierNote?: string | null;
      }>;

      const existingRefund = refunds.find(
        (r) => r.refundReceiptId === input.refundReceiptId,
      );

      if (existingRefund) {
        const refundedAt = existingRefund.refundedAt
          ? new Date(existingRefund.refundedAt)
          : order.updatedAt;

        return {
          refundReceiptId: existingRefund.refundReceiptId,
          orderId: order.id,
          receiptId: input.receiptId,
          customer: {
            id: customer.id,
            phone: customer.phone ?? "",
            name: customer.name ?? null,
          },
          loyalty: {
            memberId: member.id,
            balanceBefore: existingRefund.balanceBefore ?? member.balance,
            balanceAfter: existingRefund.balanceAfter ?? member.balance,
            pointsRestored: existingRefund.pointsRestored,
            pointsRevoked: existingRefund.pointsRevoked,
          },
          refund: {
            returnAmountCents: existingRefund.returnAmountCents,
            refundCashAmountCents:
              existingRefund.refundCashAmountCents ??
              Math.max(
                0,
                existingRefund.returnAmountCents - existingRefund.pointsRestored,
              ),
            isFullRefund:
              existingRefund.isFullRefund ?? (order.status === "CANCELED"),
            remainingOrderAmountCents:
              existingRefund.remainingOrderAmountCents ?? 0,
          },
          refundedAt,
        };
      }

      // 6. Проверка возможности возврата:
      // Если исходный заказ уже полностью возвращен
      if (order.status === "CANCELED" || meta.isFullyRefunded === true) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Order has already been fully refunded",
        });
      }

      // 7. Извлечение ранее возвращенных значений из order.metadata
      const previouslyRefundedAmountCents = Number(
        meta.totalRefundedAmountCents ?? 0,
      );
      const previouslyRestoredPoints = Number(meta.totalRestoredPoints ?? 0);
      const previouslyRevokedPoints = Number(meta.totalRevokedPoints ?? 0);

      // 8. Расчет суммы возврата:
      // - Если передан input.returnAmountCents и он > 0, использовать его.
      // - Иначе, если передан непустой массив input.items, сумма возврата = сумма (quantity * priceCents).
      // - Иначе вернуть полный оставшийся остаток чека.
      let returnAmountCents: number;
      if (input.returnAmountCents && input.returnAmountCents > 0) {
        returnAmountCents = input.returnAmountCents;
      } else if (input.items && input.items.length > 0) {
        returnAmountCents = input.items.reduce(
          (sum, item) => sum + item.quantity * item.priceCents,
          0,
        );
      } else {
        returnAmountCents = order.amount - previouslyRefundedAmountCents;
      }

      if (returnAmountCents <= 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Return amount must be positive",
        });
      }

      const availableToRefund = order.amount - previouslyRefundedAmountCents;
      if (returnAmountCents > availableToRefund) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Return amount exceeds remaining order total",
        });
      }

      // 9. Вызов функции расчета возврата лояльности calculatePosOrderRefund
      let calculation;
      try {
        calculation = calculatePosOrderRefund({
          orderTotalAmountCents: order.amount,
          orderDiscountCents: order.discountAmount,
          orderPointsEarned: Number(meta.pointsEarned ?? 0),
          returnAmountCents,
          previouslyRefundedAmountCents,
          previouslyRestoredPoints,
          previouslyRevokedPoints,
        });
      } catch (err) {
        throw new ORPCError("BAD_REQUEST", {
          message:
            err instanceof Error ? err.message : "Failed to calculate refund",
        });
      }

      // 10. Пересчет баланса клиента (с потоварным аннулированием кешбэка при частичном возврате)
      const pointsRestored = calculation.pointsToRestore;
      let pointsRevoked = calculation.cashbackToRevoke;
      let updatedRevokedBySku: Record<string, number> | undefined;

      const previouslyRevokedBySku =
        meta.revokedBySku && typeof meta.revokedBySku === "object" && !Array.isArray(meta.revokedBySku)
          ? (meta.revokedBySku as Record<string, number>)
          : {};

      if (input.items && input.items.length > 0 && Array.isArray(meta.itemBreakdown)) {
        const itemizedResult = calculateItemizedCashbackRevoke({
          itemBreakdown: meta.itemBreakdown as RefundItemBreakdownEntry[],
          returnedItems: input.items.map((i) => ({
            sku: i.sku,
            name: i.name,
            quantity: i.quantity,
          })),
          previouslyRevokedBySku,
        });

        if (itemizedResult.itemized) {
          pointsRevoked = itemizedResult.cashbackToRevoke;
          updatedRevokedBySku = itemizedResult.revokedBySku;
        }
      }

      const balanceBefore = member.balance;
      const balanceAfter = Math.max(
        0,
        balanceBefore + pointsRestored - pointsRevoked,
      );
      const newLifetime = Math.max(0, member.lifetimePoints - pointsRevoked);

      const now = new Date();

      // Обновляем запись участника программы лояльности
      await tx
        .update(schema.loyaltyMember)
        .set({
          balance: balanceAfter,
          lifetimePoints: newLifetime,
          updatedAt: now,
        })
        .where(eq(schema.loyaltyMember.id, member.id));

      // 11. Добавление транзакций в schema.loyaltyTransaction
      if (pointsRestored > 0) {
        await tx.insert(schema.loyaltyTransaction).values({
          memberId: member.id,
          delta: pointsRestored,
          balanceAfter: balanceBefore + pointsRestored,
          reason: "ROLLBACK",
          eventId: input.refundReceiptId,
          note: `1C POS return of redeemed points for receipt #${input.receiptId}`,
        });

        // Откат FIFO-распределения списания: если чек был оплачен бонусами
        // (есть redeemTransactionId в metadata), восстанавливаем ёмкость
        // соответствующих EARN-партий. Для старых заказов (до этапа 23)
        // redeemTransactionId может отсутствовать — тогда просто пропускаем.
        const redeemTransactionId = meta.redeemTransactionId;
        if (typeof redeemTransactionId === "string" && redeemTransactionId.length > 0) {
          await reverseAllocationsForTransaction(tx, redeemTransactionId, pointsRestored);
        }
      }

      if (pointsRevoked > 0) {
        await tx.insert(schema.loyaltyTransaction).values({
          memberId: member.id,
          delta: -pointsRevoked,
          balanceAfter,
          reason: "ROLLBACK",
          eventId: input.refundReceiptId,
          note: `1C POS rollback of earned cashback for receipt #${input.receiptId}`,
        });
      }

      // 12. Обновление заказа schema.order
      const newTotalRefundedAmountCents =
        previouslyRefundedAmountCents + returnAmountCents;
      const newTotalRestoredPoints =
        previouslyRestoredPoints + pointsRestored;
      const newTotalRevokedPoints =
        previouslyRevokedPoints + pointsRevoked;

      const newRefundRecord = {
        refundReceiptId: input.refundReceiptId,
        returnAmountCents,
        refundCashAmountCents: calculation.refundCashAmountCents,
        pointsRestored,
        pointsRevoked,
        isFullRefund: calculation.isFullRefund,
        remainingOrderAmountCents: calculation.remainingOrderAmountCents,
        balanceBefore,
        balanceAfter,
        refundedAt: now.toISOString(),
        cashierNote: input.cashierNote ?? null,
      };

      const updatedMetadata = {
        ...meta,
        totalRefundedAmountCents: newTotalRefundedAmountCents,
        totalRestoredPoints: newTotalRestoredPoints,
        totalRevokedPoints: newTotalRevokedPoints,
        isFullyRefunded: calculation.isFullRefund,
        refunds: [...refunds, newRefundRecord],
        ...(updatedRevokedBySku !== undefined ? { revokedBySku: updatedRevokedBySku } : {}),
      };

      await tx
        .update(schema.order)
        .set({
          metadata: updatedMetadata,
          ...(calculation.isFullRefund ? { status: "CANCELED" as const } : {}),
          updatedAt: now,
        })
        .where(eq(schema.order.id, order.id));

      // 13. Возврат типизированного ответа
      return {
        refundReceiptId: input.refundReceiptId,
        orderId: order.id,
        receiptId: input.receiptId,
        customer: {
          id: customer.id,
          phone: customer.phone ?? "",
          name: customer.name ?? null,
        },
        loyalty: {
          memberId: member.id,
          balanceBefore,
          balanceAfter,
          pointsRestored,
          pointsRevoked,
        },
        refund: {
          returnAmountCents,
          refundCashAmountCents: calculation.refundCashAmountCents,
          isFullRefund: calculation.isFullRefund,
          remainingOrderAmountCents: calculation.remainingOrderAmountCents,
        },
        refundedAt: now,
      };
    });
  });

const shiftClose = os.pos.shiftClose
  .use(requireSession)
  .handler(async ({ input }) => {
    return await db().transaction(async (tx) => {
      // 1. Определение временного окна смены
      const closedAt = input.closedAt ?? new Date();
      let openedAt: Date;

      if (input.openedAt) {
        openedAt = input.openedAt;
      } else {
        const prevShift = await tx.query.posShiftReconciliation.findFirst({
          orderBy: desc(schema.posShiftReconciliation.closedAt),
        });

        if (prevShift?.closedAt) {
          openedAt = prevShift.closedAt;
        } else {
          const startOfToday = new Date(closedAt);
          startOfToday.setHours(0, 0, 0, 0);
          openedAt = startOfToday;
        }
      }

      // 2. Выборка и агрегация чеков за смену
      const orders = await tx.query.order.findMany({
        where: and(
          eq(schema.order.status, "PAID"),
          isNull(schema.order.deletedAt),
          or(
            and(
              gte(schema.order.createdAt, openedAt),
              lte(schema.order.createdAt, closedAt),
            ),
            sql`(${schema.order.metadata}->>'shiftNumber') = ${String(input.shiftNumber)}`,
          ),
        ),
      });

      let totalSalesCents = 0;
      let totalDiscountPointsCents = 0;
      let totalEarnedPointsCents = 0;

      for (const order of orders) {
        totalSalesCents += order.amount;
        totalDiscountPointsCents += order.discountAmount;
        const meta = (order.metadata || {}) as Record<string, unknown>;
        totalEarnedPointsCents += Number(meta.pointsEarned ?? 0);
      }

      const receiptsCount = orders.length;

      // 3. Выполнить сверку через reconcilePosShift
      const reconciliation = reconcilePosShift({
        shiftNumber: input.shiftNumber,
        dbTotalSalesCents: totalSalesCents,
        dbDiscountCents: totalDiscountPointsCents,
        dbEarnedPointsCents: totalEarnedPointsCents,
        dbReceiptsCount: receiptsCount,
        oneCDiscountCents: input.oneCDiscountCents,
        oneCTotalSalesCents: input.oneCTotalSalesCents,
        oneCReceiptsCount: input.oneCReceiptsCount,
      });

      // 4. Сохранить запись в schema.posShiftReconciliation
      const [reconciliationRecord] = await tx
        .insert(schema.posShiftReconciliation)
        .values({
          shiftNumber: input.shiftNumber,
          openedAt,
          closedAt,
          totalSalesCents,
          totalDiscountPointsCents,
          totalEarnedPointsCents,
          receiptsCount,
          oneCDiscountCents: input.oneCDiscountCents,
          status: reconciliation.status,
          notes: reconciliation.message,
        })
        .returning();

      if (!reconciliationRecord) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to persist shift reconciliation record",
        });
      }

      // 5. Вернуть типизированный ответ, соответствующий posShiftCloseOutput
      return {
        reconciliationId: reconciliationRecord.id,
        shiftNumber: reconciliationRecord.shiftNumber,
        openedAt: reconciliationRecord.openedAt,
        closedAt: reconciliationRecord.closedAt ?? closedAt,
        status: reconciliation.status,
        summary: {
          totalSalesCents,
          totalDiscountPointsCents,
          totalEarnedPointsCents,
          receiptsCount,
          oneCDiscountCents: input.oneCDiscountCents,
          discountDiscrepancyCents: reconciliation.discountDiscrepancyCents,
        },
        message: reconciliation.message,
        closedAtFormatted: (reconciliationRecord.closedAt ?? closedAt).toISOString(),
      };
    });
  });

const catalogSync = os.pos.catalogSync
  .use(requireSession)
  .handler(async ({ input }) => {
    return await db().transaction(async (tx) => {
      // 1. Проверка входного массива items
      if (!input.items || input.items.length === 0) {
        return {
          processedCount: 0,
          createdCount: 0,
          updatedCount: 0,
          items: [],
          syncedAt: new Date(),
        };
      }

      // 2. Дедупликация входного массива по sku (последняя запись берет приоритет)
      const uniqueItemsMap = new Map<string, (typeof input.items)[number]>();
      for (const item of input.items) {
        uniqueItemsMap.set(item.sku, item);
      }
      const uniqueItems = Array.from(uniqueItemsMap.values());

      // 3. Получение списка существующих SKU для подсчета созданных и обновленных
      const skus = uniqueItems.map((i) => i.sku);
      const existingRows = await tx
        .select({ id: schema.posProduct.id, sku: schema.posProduct.sku })
        .from(schema.posProduct)
        .where(inArray(schema.posProduct.sku, skus));
      const existingSkuSet = new Set(existingRows.map((r) => r.sku));

      // 4. Выполнение пакетного upsert в schema.posProduct
      // Если marginGroup явно передан — обновляем его; иначе при вставке вычисляем автоматически,
      // а при обновлении существующего товара НЕ затираем вручную назначенную группу.
      const now = new Date();
      const buildRow = (item: (typeof uniqueItems)[number]) => ({
        sku: item.sku,
        name: item.name,
        brand: item.brand ?? null,
        priceCents: item.priceCents,
        costCents: item.costCents ?? null,
        stockQuantity: item.stockQuantity ?? 0,
        category: item.category ?? null,
        marginGroup:
          item.marginGroup ??
          resolveEffectiveMarginGroup({
            category: item.category,
            name: item.name,
          }),
        metadata: { syncSource: input.syncSource ?? "1C_ENTERPRISE" },
        updatedAt: now,
      });

      const itemsWithExplicitGroup = uniqueItems.filter((i) => i.marginGroup !== undefined);
      const itemsWithoutExplicitGroup = uniqueItems.filter((i) => i.marginGroup === undefined);

      const syncedItems: Array<typeof schema.posProduct.$inferSelect> = [];

      if (itemsWithExplicitGroup.length > 0) {
        const rows = await tx
          .insert(schema.posProduct)
          .values(itemsWithExplicitGroup.map(buildRow))
          .onConflictDoUpdate({
            target: schema.posProduct.sku,
            set: {
              name: sql`excluded.name`,
              brand: sql`excluded.brand`,
              priceCents: sql`excluded.price_cents`,
              costCents: sql`coalesce(excluded.cost_cents, ${schema.posProduct.costCents})`,
              stockQuantity: sql`excluded.stock_quantity`,
              category: sql`excluded.category`,
              marginGroup: sql`excluded.margin_group`,
              metadata: sql`excluded.metadata`,
              deletedAt: null,
              updatedAt: now,
            },
          })
          .returning();
        syncedItems.push(...rows);
      }

      if (itemsWithoutExplicitGroup.length > 0) {
        const rows = await tx
          .insert(schema.posProduct)
          .values(itemsWithoutExplicitGroup.map(buildRow))
          .onConflictDoUpdate({
            target: schema.posProduct.sku,
            set: {
              name: sql`excluded.name`,
              brand: sql`excluded.brand`,
              priceCents: sql`excluded.price_cents`,
              costCents: sql`coalesce(excluded.cost_cents, ${schema.posProduct.costCents})`,
              stockQuantity: sql`excluded.stock_quantity`,
              category: sql`excluded.category`,
              metadata: sql`excluded.metadata`,
              deletedAt: null,
              updatedAt: now,
            },
          })
          .returning();
        syncedItems.push(...rows);
      }

      // 5. Подсчет обработанных, созданных и обновленных записей
      const processedCount = syncedItems.length;
      const createdCount = uniqueItems.filter((i) => !existingSkuSet.has(i.sku)).length;
      const updatedCount = uniqueItems.filter((i) => existingSkuSet.has(i.sku)).length;

      // 6. Возврат типизированного ответа
      return {
        processedCount,
        createdCount,
        updatedCount,
        items: syncedItems.map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          brand: p.brand ?? null,
          priceCents: p.priceCents,
          costCents: p.costCents ?? null,
          stockQuantity: p.stockQuantity,
          category: p.category ?? null,
          marginGroup: isMarginGroupCode(p.marginGroup) ? p.marginGroup : "A",
        })),
        syncedAt: now,
      };
    });
  });

const otpRequest = os.pos.otpRequest
  .use(requireSession)
  .handler(async ({ input }) => {
    let normalizedPhone: string;
    try {
      normalizedPhone = normalizeKzPhone(input.phone);
    } catch {
      throw new ORPCError("BAD_REQUEST", {
        message: "Invalid Kazakhstan phone number format",
      });
    }

    const generated = otpService.generate(normalizedPhone, {
      ttlSeconds: 120,
      maxAttempts: 3,
    });

    try {
      const dispatcher = createWhatsAppNotificationDispatcher();
      // Отправка в WhatsApp выполняется без блокировки ответа кассового терминала
      void dispatcher.notifyOtp(normalizedPhone, generated.code, 120).catch(() => {});
    } catch {
      // Сбой инициализации диспетчера не блокирует кассу
    }

    return {
      ok: true,
      phone: normalizedPhone,
      ttlSeconds: 120,
      message: "Код подтверждения отправлен в WhatsApp",
    };
  });

const otpVerify = os.pos.otpVerify
  .use(requireSession)
  .handler(async ({ input }) => {
    let normalizedPhone: string;
    try {
      normalizedPhone = normalizeKzPhone(input.phone);
    } catch {
      throw new ORPCError("BAD_REQUEST", {
        message: "Invalid Kazakhstan phone number format",
      });
    }

    const result = otpService.verify(normalizedPhone, input.code);

    if (result.success) {
      return {
        ok: true,
        verified: true,
        status: result.status,
        attemptsLeft: result.attemptsLeft,
        message: "Код успешно подтвержден",
      };
    }

    return {
      ok: false,
      verified: false,
      status: result.status,
      attemptsLeft: result.attemptsLeft,
      message: result.error || "Неверный код подтверждения",
    };
  });

async function loadMarginGroupsWithCounts(tx: Tx) {
  const [groupRows, countRows] = await Promise.all([
    tx.select().from(schema.marginGroup),
    tx
      .select({
        marginGroup: schema.posProduct.marginGroup,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.posProduct)
      .where(isNull(schema.posProduct.deletedAt))
      .groupBy(schema.posProduct.marginGroup),
  ]);

  const groupByCode = new Map<
    schema.MarginGroupCode,
    typeof schema.marginGroup.$inferSelect
  >();
  for (const row of groupRows) {
    if (isMarginGroupCode(row.code)) {
      groupByCode.set(row.code, row);
    }
  }

  const countByCode = new Map<schema.MarginGroupCode, number>();
  for (const row of countRows) {
    if (isMarginGroupCode(row.marginGroup)) {
      countByCode.set(row.marginGroup, Number(row.count ?? 0));
    }
  }

  return schema.MARGIN_GROUP_CODES.map((code) => {
    const stored = groupByCode.get(code);
    const fallback = MARGIN_GROUP_DEFINITIONS[code];
    const multiplierBps = stored?.multiplierBps ?? fallback.multiplierBps;
    return {
      code,
      label: stored?.label ?? fallback.label,
      description: stored?.description ?? fallback.description ?? null,
      multiplierBps,
      multiplier: multiplierBps / 10_000,
      isExclusion: stored?.isExclusion ?? fallback.isExclusion,
      productCount: countByCode.get(code) ?? 0,
    };
  });
}

const listMarginGroups = os.pos.listMarginGroups
  .use(requireSession)
  .handler(async () => {
    return await db().transaction(async (tx) => {
      const [groups, settingRows] = await Promise.all([
        loadMarginGroupsWithCounts(tx),
        tx
          .select({
            minEarnOrderAmountCents: schema.workspaceSetting.minEarnOrderAmountCents,
          })
          .from(schema.workspaceSetting)
          .where(eq(schema.workspaceSetting.id, schema.WORKSPACE_SETTING_ID))
          .limit(1),
      ]);

      const minEarnOrderAmountCents =
        settingRows[0]?.minEarnOrderAmountCents ?? DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS;

      return {
        groups,
        minEarnOrderAmountCents,
      };
    });
  });

const listReconciliations = os.pos.listReconciliations
  .use(requireSession)
  .handler(async ({ input }) => {
    const limit = input?.limit ?? 50;
    const shiftNumber = input?.shiftNumber;

    const rows = await db()
      .select()
      .from(schema.posShiftReconciliation)
      .where(
        shiftNumber !== undefined
          ? eq(schema.posShiftReconciliation.shiftNumber, shiftNumber)
          : undefined,
      )
      .orderBy(desc(schema.posShiftReconciliation.closedAt))
      .limit(limit);

    return {
      items: rows.map((row) => ({
        id: row.id,
        shiftNumber: row.shiftNumber,
        openedAt: row.openedAt,
        closedAt: row.closedAt,
        totalSalesCents: row.totalSalesCents,
        totalDiscountPointsCents: row.totalDiscountPointsCents,
        totalEarnedPointsCents: row.totalEarnedPointsCents,
        receiptsCount: row.receiptsCount,
        oneCDiscountCents: row.oneCDiscountCents,
        discountDiscrepancyCents: row.oneCDiscountCents - row.totalDiscountPointsCents,
        status: row.status,
        notes: row.notes,
      })),
    };
  });

async function buildBonusRulesOverview(tx: Tx) {
  const program = await getOrCreateDefaultLoyaltyProgram(tx);
  const [groups, tiers, settingRows] = await Promise.all([
    loadMarginGroupsWithCounts(tx),
    getOrCreateDefaultTiers(tx, program.id),
    tx
      .select({
        minEarnOrderAmountCents: schema.workspaceSetting.minEarnOrderAmountCents,
        maxRedemptionPercentBps: schema.workspaceSetting.maxRedemptionPercentBps,
        bonusTtlDays: schema.workspaceSetting.bonusTtlDays,
        minMarginPercentBps: schema.workspaceSetting.minMarginPercentBps,
        budgetWarningThresholdBps: schema.workspaceSetting.budgetWarningThresholdBps,
        budgetCriticalThresholdBps: schema.workspaceSetting.budgetCriticalThresholdBps,
        dailyReportEnabled: schema.workspaceSetting.dailyReportEnabled,
        ownerPhone: schema.workspaceSetting.ownerPhone,
      })
      .from(schema.workspaceSetting)
      .where(eq(schema.workspaceSetting.id, schema.WORKSPACE_SETTING_ID))
      .limit(1),
  ]);

  const settings = settingRows[0];

  return {
    programId: program.id,
    overview: {
      groups,
      tiers: tiers.map((tier) => {
        const earnRateBps = getTierEarnRateBps(tier);
        return {
          id: tier.id,
          name: tier.name,
          threshold: tier.threshold,
          earnRateBps,
          earnRatePercent: earnRateBps / 100,
          sortOrder: tier.sortOrder,
        };
      }),
      settings: {
        minEarnOrderAmountCents:
          settings?.minEarnOrderAmountCents ?? DEFAULT_MIN_EARN_ORDER_AMOUNT_CENTS,
        maxRedemptionPercentBps: settings?.maxRedemptionPercentBps ?? 1500,
        bonusTtlDays: settings?.bonusTtlDays ?? 180,
        minMarginPercentBps: settings?.minMarginPercentBps ?? 1000,
        budgetWarningThresholdBps: settings?.budgetWarningThresholdBps ?? 250,
        budgetCriticalThresholdBps: settings?.budgetCriticalThresholdBps ?? 300,
        dailyReportEnabled: settings?.dailyReportEnabled ?? true,
        ownerPhone: settings?.ownerPhone ?? null,
      },
    },
  };
}

const getBonusRulesOverview = os.pos.getBonusRulesOverview
  .use(requireSession)
  .handler(async () => {
    return await db().transaction(async (tx) => {
      const { overview } = await buildBonusRulesOverview(tx);
      return overview;
    });
  });

const updateBonusRulesConfig = os.pos.updateBonusRulesConfig
  .use(requireSession)
  .use(requireOwner)
  .handler(async ({ input, context }) => {
    return await db().transaction(async (tx) => {
      const { programId, overview: before } = await buildBonusRulesOverview(tx);

      const effectiveWarning =
        input.budgetWarningThresholdBps ?? before.settings.budgetWarningThresholdBps;
      const effectiveCritical =
        input.budgetCriticalThresholdBps ?? before.settings.budgetCriticalThresholdBps;

      if (effectiveCritical < effectiveWarning) {
        throw new ORPCError("BAD_REQUEST", {
          message:
            "Критический порог бюджета не может быть меньше порога предупреждения",
        });
      }

      let normalizedOwnerPhone: string | null | undefined = undefined;
      if (input.ownerPhone !== undefined) {
        const trimmed = input.ownerPhone?.trim() ?? "";
        if (trimmed.length === 0) {
          normalizedOwnerPhone = null;
        } else {
          const parsed = tryNormalizeKzPhone(trimmed);
          if (!parsed) {
            throw new ORPCError("BAD_REQUEST", {
              message: "Invalid Kazakhstan phone number format for ownerPhone",
            });
          }
          normalizedOwnerPhone = parsed;
        }
      }

      const now = new Date();
      const nextSettingsValues = {
        minEarnOrderAmountCents:
          input.minEarnOrderAmountCents ?? before.settings.minEarnOrderAmountCents,
        bonusTtlDays: input.bonusTtlDays ?? before.settings.bonusTtlDays,
        maxRedemptionPercentBps:
          input.maxRedemptionPercentBps ?? before.settings.maxRedemptionPercentBps,
        minMarginPercentBps:
          input.minMarginPercentBps ?? before.settings.minMarginPercentBps,
        budgetWarningThresholdBps: effectiveWarning,
        budgetCriticalThresholdBps: effectiveCritical,
        dailyReportEnabled:
          input.dailyReportEnabled ?? before.settings.dailyReportEnabled,
        ownerPhone:
          normalizedOwnerPhone !== undefined
            ? normalizedOwnerPhone
            : before.settings.ownerPhone,
        updatedAt: now,
      };

      await tx
        .insert(schema.workspaceSetting)
        .values({
          id: schema.WORKSPACE_SETTING_ID,
          ...nextSettingsValues,
        })
        .onConflictDoUpdate({
          target: schema.workspaceSetting.id,
          set: nextSettingsValues,
        });

      if (input.groups && input.groups.length > 0) {
        for (const group of input.groups) {
          const fallback = MARGIN_GROUP_DEFINITIONS[group.code];
          await tx
            .insert(schema.marginGroup)
            .values({
              code: group.code,
              label: fallback.label,
              description: fallback.description ?? null,
              multiplierBps: group.multiplierBps,
              isExclusion: group.isExclusion,
              sortOrder: fallback.sortOrder,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: schema.marginGroup.code,
              set: {
                multiplierBps: group.multiplierBps,
                isExclusion: group.isExclusion,
                updatedAt: now,
              },
            });
        }
      }

      if (input.tiers && input.tiers.length > 0) {
        for (const tier of input.tiers) {
          await tx
            .update(schema.loyaltyTier)
            .set({
              threshold: tier.threshold,
              earnMultiplier: tier.earnRateBps,
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.loyaltyTier.id, tier.id),
                eq(schema.loyaltyTier.programId, programId),
              ),
            );
        }
      }

      const { overview: after } = await buildBonusRulesOverview(tx);

      await tx.insert(schema.auditLog).values({
        actor: "user",
        actorId: context.user.id,
        action: "updateBonusRulesConfig",
        entity: "bonus_rules",
        entityId: schema.WORKSPACE_SETTING_ID,
        before,
        after,
        ip: ipFromHeaders(context.headers),
        userAgent: context.headers.get("user-agent"),
      });

      return after;
    });
  });

const assignMarginGroup = os.pos.assignMarginGroup
  .use(requireSession)
  .use(requireOwner)
  .handler(async ({ input }) => {
    const uniqueSkus = Array.from(
      new Set(input.skus.map((s) => s.trim()).filter(Boolean)),
    );
    const now = new Date();

    const updatedRows = await db()
      .update(schema.posProduct)
      .set({
        marginGroup: input.marginGroup,
        updatedAt: now,
      })
      .where(
        and(
          inArray(schema.posProduct.sku, uniqueSkus),
          isNull(schema.posProduct.deletedAt),
        ),
      )
      .returning({ sku: schema.posProduct.sku });

    return {
      updatedCount: updatedRows.length,
      marginGroup: input.marginGroup,
      skus: updatedRows.map((r) => r.sku),
      updatedAt: now,
    };
  });

export const posRouter = {
  lookup,
  calculate,
  commit,
  refund,
  shiftClose,
  listReconciliations,
  catalogSync,
  otpRequest,
  otpVerify,
  listMarginGroups,
  getBonusRulesOverview,
  updateBonusRulesConfig,
  assignMarginGroup,
};
