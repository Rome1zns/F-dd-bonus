import { oc } from "@orpc/contract";
import { z } from "zod";

export const adjustmentReason = z.enum(["COMPENSATION", "CASHIER_ERROR", "PROMO", "OTHER"]);

export const customerAdminItem = z.object({
  customerId: z.string().uuid(),
  memberId: z.string().uuid().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  balance: z.number().int(),
  lifetimePoints: z.number().int(),
  isFrozen: z.boolean(),
  createdAt: z.coerce.date(),
});

export const customerAdmin = {
  list: oc
    .route({
      method: "GET",
      path: "/customer-admin",
      summary: "Список клиентов с бонусным балансом (поиск по телефону или имени)",
    })
    .input(
      z.object({
        search: z.string().max(32).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
    )
    .output(
      z.object({
        items: z.array(customerAdminItem),
        total: z.number().int(),
        page: z.number().int(),
        limit: z.number().int(),
      }),
    ),
  detail: oc
    .route({
      method: "GET",
      path: "/customer-admin/detail",
      summary: "Карточка клиента: чеки и бонусные операции",
    })
    .input(z.object({ customerId: z.string().uuid() }))
    .output(
      z.object({
        customer: customerAdminItem,
        receipts: z.array(
          z.object({
            orderId: z.string().uuid(),
            receiptId: z.string().nullable(),
            amount: z.number().int(),
            discountAmount: z.number().int(),
            status: z.string(),
            createdAt: z.coerce.date(),
          }),
        ),
        transactions: z.array(
          z.object({
            id: z.string().uuid(),
            delta: z.number().int(),
            balanceAfter: z.number().int(),
            reason: z.string(),
            adjustmentReason: adjustmentReason.nullable(),
            note: z.string().nullable(),
            createdAt: z.coerce.date(),
          }),
        ),
      }),
    ),
  setFrozen: oc
    .route({
      method: "POST",
      path: "/customer-admin/set-frozen",
      summary: "Заморозить или разморозить бонусный счёт клиента",
    })
    .input(z.object({ memberId: z.string().uuid(), frozen: z.boolean() }))
    .output(z.object({ memberId: z.string().uuid(), isFrozen: z.boolean() })),
  adjust: oc
    .route({
      method: "POST",
      path: "/customer-admin/adjust",
      summary: "Ручная корректировка бонусного баланса с причиной",
    })
    .input(
      z.object({
        memberId: z.string().uuid(),
        delta: z
          .number()
          .int()
          .refine((v) => v !== 0, "delta не может быть 0")
          .refine((v) => Math.abs(v) <= 10_000_000, "|delta| не больше 10 000 000"),
        reason: adjustmentReason,
        comment: z.string().max(500).optional(),
      }),
    )
    .output(z.object({ transactionId: z.string().uuid(), balance: z.number().int() })),
};
