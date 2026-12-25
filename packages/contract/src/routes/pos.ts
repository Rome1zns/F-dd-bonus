import { oc } from "@orpc/contract";
import { z } from "zod";

export const posCustomerLookupInput = z.object({
  phone: z.string().min(1),
});

export const posCustomerLookupOutput = z.object({
  customer: z.object({
    id: z.string().uuid(),
    phone: z.string(),
    name: z.string().nullable(),
    isNew: z.boolean(),
  }),
  loyalty: z.object({
    memberId: z.string().uuid(),
    balance: z.number().int(),
    lifetimePoints: z.number().int(),
    isFrozen: z.boolean(),
  }),
});

export type PosCustomerLookupInput = z.infer<typeof posCustomerLookupInput>;
export type PosCustomerLookupOutput = z.infer<typeof posCustomerLookupOutput>;

export const marginGroupCodeSchema = z.enum(["A", "B", "C", "D"]);
export type MarginGroupCode = z.infer<typeof marginGroupCodeSchema>;

export const posOrderItemBreakdownOutput = z.object({
  sku: z.string().nullable(),
  name: z.string(),
  quantity: z.number().int(),
  lineTotalCents: z.number().int(),
  payableLineCents: z.number().int(),
  marginGroup: marginGroupCodeSchema,
  multiplier: z.number(),
  isExcluded: z.boolean(),
  pointsEarned: z.number().int(),
});
export type PosOrderItemBreakdownOutput = z.infer<typeof posOrderItemBreakdownOutput>;

export const posOrderItemInput = z.object({
  sku: z.string().optional(),
  name: z.string(),
  quantity: z.number().int().positive(),
  priceCents: z.number().int().nonnegative(),
});

export const posOrderCalculateInput = z.object({
  phone: z.string().min(1),
  totalAmountCents: z.number().int().nonnegative(),
  requestedDiscountCents: z.number().int().nonnegative().default(0),
  items: z.array(posOrderItemInput).optional().default([]),
});

export const posOrderCalculateOutput = z.object({
  customer: z.object({
    id: z.string().uuid(),
    phone: z.string(),
    name: z.string().nullable(),
  }),
  loyalty: z.object({
    memberId: z.string().uuid(),
    balance: z.number().int(),
    isFrozen: z.boolean(),
  }),
  order: z.object({
    totalAmountCents: z.number().int(),
    maxDiscountCents: z.number().int(),
    appliedDiscountCents: z.number().int(),
    payableAmountCents: z.number().int(),
    projectedCashbackCents: z.number().int(),
    cashbackRate: z.number(),
    minEarnOrderAmountCents: z.number().int().optional(),
    belowMinEarnThreshold: z.boolean().optional(),
    itemBreakdown: z.array(posOrderItemBreakdownOutput).optional(),
    /** Максимально допустимая скидка бонусами с учётом защиты минимальной маржи (Этап 24). */
    marginProtectionMaxDiscountCents: z.number().int().optional(),
  }),
});

export type PosOrderItemInput = z.infer<typeof posOrderItemInput>;
export type PosOrderCalculateInput = z.infer<typeof posOrderCalculateInput>;
export type PosOrderCalculateOutput = z.infer<typeof posOrderCalculateOutput>;

export const posOrderCommitInput = z.object({
  receiptId: z.string().min(1),
  phone: z.string().min(1),
  totalAmountCents: z.number().int().nonnegative(),
  discountCents: z.number().int().nonnegative().default(0),
  items: z.array(posOrderItemInput).optional().default([]),
  cashierNote: z.string().optional(),
  shiftNumber: z.number().int().positive().optional(),
});

export const posOrderCommitOutput = z.object({
  receiptId: z.string(),
  orderId: z.string().uuid(),
  customer: z.object({
    id: z.string().uuid(),
    phone: z.string(),
    name: z.string().nullable(),
  }),
  loyalty: z.object({
    memberId: z.string().uuid(),
    balanceBefore: z.number().int(),
    balanceAfter: z.number().int(),
    pointsDebited: z.number().int(),
    pointsEarned: z.number().int(),
  }),
  order: z.object({
    totalAmountCents: z.number().int(),
    discountCents: z.number().int(),
    payableAmountCents: z.number().int(),
    cashbackRate: z.number(),
    minEarnOrderAmountCents: z.number().int().optional(),
    belowMinEarnThreshold: z.boolean().optional(),
    itemBreakdown: z.array(posOrderItemBreakdownOutput).optional(),
    /** Максимально допустимая скидка бонусами с учётом защиты минимальной маржи (Этап 24). */
    marginProtectionMaxDiscountCents: z.number().int().optional(),
  }),
  committedAt: z.date(),
});

export type PosOrderCommitInput = z.infer<typeof posOrderCommitInput>;
export type PosOrderCommitOutput = z.infer<typeof posOrderCommitOutput>;

export const posOrderRefundInput = z.object({
  receiptId: z.string().min(1),
  refundReceiptId: z.string().min(1),
  returnAmountCents: z.number().int().positive().optional(),
  items: z.array(posOrderItemInput).optional().default([]),
  cashierNote: z.string().optional(),
  phone: z.string().optional(),
});

export const posOrderRefundOutput = z.object({
  refundReceiptId: z.string(),
  orderId: z.string().uuid(),
  receiptId: z.string(),
  customer: z.object({
    id: z.string().uuid(),
    phone: z.string(),
    name: z.string().nullable(),
  }),
  loyalty: z.object({
    memberId: z.string().uuid(),
    balanceBefore: z.number().int(),
    balanceAfter: z.number().int(),
    pointsRestored: z.number().int(),
    pointsRevoked: z.number().int(),
  }),
  refund: z.object({
    returnAmountCents: z.number().int(),
    refundCashAmountCents: z.number().int(),
    isFullRefund: z.boolean(),
    remainingOrderAmountCents: z.number().int(),
  }),
  refundedAt: z.date(),
});

export type PosOrderRefundInput = z.infer<typeof posOrderRefundInput>;
export type PosOrderRefundOutput = z.infer<typeof posOrderRefundOutput>;

export const posShiftCloseInput = z.object({
  shiftNumber: z.number().int().positive(),
  openedAt: z.coerce.date().optional(),
  closedAt: z.coerce.date().optional(),
  oneCDiscountCents: z.number().int().nonnegative(),
  oneCTotalSalesCents: z.number().int().nonnegative().optional(),
  oneCReceiptsCount: z.number().int().nonnegative().optional(),
  cashierNote: z.string().optional(),
});

export const posShiftCloseOutput = z.object({
  reconciliationId: z.string().uuid(),
  shiftNumber: z.number().int(),
  openedAt: z.date(),
  closedAt: z.date(),
  status: z.enum(["MATCHED", "DISCREPANCY"]),
  summary: z.object({
    totalSalesCents: z.number().int(),
    totalDiscountPointsCents: z.number().int(),
    totalEarnedPointsCents: z.number().int(),
    receiptsCount: z.number().int(),
    oneCDiscountCents: z.number().int(),
    discountDiscrepancyCents: z.number().int(),
  }),
  message: z.string(),
  closedAtFormatted: z.string(),
});

export type PosShiftCloseInput = z.infer<typeof posShiftCloseInput>;
export type PosShiftCloseOutput = z.infer<typeof posShiftCloseOutput>;

export const posCatalogItemInput = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  brand: z.string().optional(),
  priceCents: z.number().int().nonnegative(),
  stockQuantity: z.number().int().nonnegative().default(0),
  category: z.string().optional(),
  marginGroup: marginGroupCodeSchema.optional(),
  costCents: z.number().int().nonnegative().optional(),
});

export const posCatalogSyncInput = z.object({
  items: z.array(posCatalogItemInput).min(1),
  syncSource: z.string().optional().default("1C_ENTERPRISE"),
});

export const posCatalogSyncOutput = z.object({
  processedCount: z.number().int(),
  createdCount: z.number().int(),
  updatedCount: z.number().int(),
  items: z.array(
    z.object({
      id: z.string().uuid(),
      sku: z.string(),
      name: z.string(),
      brand: z.string().nullable(),
      priceCents: z.number().int(),
      stockQuantity: z.number().int(),
      category: z.string().nullable(),
      marginGroup: marginGroupCodeSchema.optional(),
      costCents: z.number().int().nullable().optional(),
    }),
  ),
  syncedAt: z.date(),
});

export type PosCatalogItemInput = z.infer<typeof posCatalogItemInput>;
export type PosCatalogSyncInput = z.infer<typeof posCatalogSyncInput>;
export type PosCatalogSyncOutput = z.infer<typeof posCatalogSyncOutput>;

export const posOtpRequestInput = z.object({
  phone: z.string().min(1),
  amountCents: z.number().int().nonnegative().optional(),
});

export const posOtpRequestOutput = z.object({
  ok: z.boolean(),
  phone: z.string(),
  ttlSeconds: z.number().int(),
  message: z.string(),
});

export const posOtpVerifyInput = z.object({
  phone: z.string().min(1),
  code: z.string().length(4),
});

export const posOtpVerifyOutput = z.object({
  ok: z.boolean(),
  verified: z.boolean(),
  status: z.string(),
  attemptsLeft: z.number().int(),
  message: z.string(),
});

export type PosOtpRequestInput = z.infer<typeof posOtpRequestInput>;
export type PosOtpRequestOutput = z.infer<typeof posOtpRequestOutput>;
export type PosOtpVerifyInput = z.infer<typeof posOtpVerifyInput>;
export type PosOtpVerifyOutput = z.infer<typeof posOtpVerifyOutput>;

export const posMarginGroupOutput = z.object({
  code: marginGroupCodeSchema,
  label: z.string(),
  description: z.string().nullable(),
  multiplierBps: z.number().int(),
  multiplier: z.number(),
  isExclusion: z.boolean(),
  productCount: z.number().int(),
});

export const posListMarginGroupsOutput = z.object({
  groups: z.array(posMarginGroupOutput),
  minEarnOrderAmountCents: z.number().int(),
});

export const posAssignMarginGroupInput = z.object({
  skus: z.array(z.string().min(1)).min(1),
  marginGroup: marginGroupCodeSchema,
});

export const posAssignMarginGroupOutput = z.object({
  updatedCount: z.number().int(),
  marginGroup: marginGroupCodeSchema,
  skus: z.array(z.string()),
  updatedAt: z.date(),
});

export type PosMarginGroupOutput = z.infer<typeof posMarginGroupOutput>;
export type PosListMarginGroupsOutput = z.infer<typeof posListMarginGroupsOutput>;
export type PosAssignMarginGroupInput = z.infer<typeof posAssignMarginGroupInput>;
export type PosAssignMarginGroupOutput = z.infer<typeof posAssignMarginGroupOutput>;

export const posReconciliationItemOutput = z.object({
  id: z.string(),
  shiftNumber: z.number().int(),
  openedAt: z.date(),
  closedAt: z.date().nullable(),
  totalSalesCents: z.number().int(),
  totalDiscountPointsCents: z.number().int(),
  totalEarnedPointsCents: z.number().int(),
  receiptsCount: z.number().int(),
  oneCDiscountCents: z.number().int(),
  discountDiscrepancyCents: z.number().int(),
  status: z.string(),
  notes: z.string().nullable(),
});

export const posListReconciliationsInput = z
  .object({
    limit: z.number().int().min(1).max(200).default(50),
    shiftNumber: z.number().int().positive().optional(),
  })
  .optional();

export const posListReconciliationsOutput = z.object({
  items: z.array(posReconciliationItemOutput),
});

export const posBonusRulesOverviewOutput = z.object({
  groups: z.array(posMarginGroupOutput),
  tiers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      threshold: z.number().int(),
      earnRateBps: z.number().int(),
      earnRatePercent: z.number(),
      sortOrder: z.number().int(),
    }),
  ),
  settings: z.object({
    minEarnOrderAmountCents: z.number().int(),
    maxRedemptionPercentBps: z.number().int(),
    bonusTtlDays: z.number().int(),
    minMarginPercentBps: z.number().int(),
    budgetWarningThresholdBps: z.number().int(),
    budgetCriticalThresholdBps: z.number().int(),
    dailyReportEnabled: z.boolean().optional(),
    ownerPhone: z.string().nullable().optional(),
  }),
});

export const posUpdateBonusRulesConfigInput = z.object({
  minEarnOrderAmountCents: z.number().int().min(0).max(1_000_000).optional(),
  bonusTtlDays: z.number().int().min(1).max(3650).optional(),
  maxRedemptionPercentBps: z.number().int().min(0).max(10_000).optional(),
  minMarginPercentBps: z.number().int().min(0).max(9_900).optional(),
  budgetWarningThresholdBps: z.number().int().min(0).max(10_000).optional(),
  budgetCriticalThresholdBps: z.number().int().min(0).max(10_000).optional(),
  dailyReportEnabled: z.boolean().optional(),
  ownerPhone: z.string().nullable().optional(),
  groups: z
    .array(
      z.object({
        code: marginGroupCodeSchema,
        multiplierBps: z.number().int().min(0).max(20_000),
        isExclusion: z.boolean(),
      }),
    )
    .optional(),
  tiers: z
    .array(
      z.object({
        id: z.string().min(1),
        threshold: z.number().int().min(0),
        earnRateBps: z.number().int().min(0).max(5_000),
      }),
    )
    .optional(),
});

export type PosReconciliationItemOutput = z.infer<typeof posReconciliationItemOutput>;
export type PosListReconciliationsOutput = z.infer<typeof posListReconciliationsOutput>;
export type PosBonusRulesOverviewOutput = z.infer<typeof posBonusRulesOverviewOutput>;
export type PosUpdateBonusRulesConfigInput = z.infer<typeof posUpdateBonusRulesConfigInput>;

export const pos = {
  lookup: oc
    .route({
      method: "POST",
      path: "/pos/customers/lookup",
      summary: "POS customer lookup and auto-registration",
    })
    .input(posCustomerLookupInput)
    .output(posCustomerLookupOutput),
  calculate: oc
    .route({
      method: "POST",
      path: "/pos/orders/calculate",
      summary: "Calculate POS order discount and projected cashback",
    })
    .input(posOrderCalculateInput)
    .output(posOrderCalculateOutput),
  commit: oc
    .route({
      method: "POST",
      path: "/pos/orders/commit",
      summary: "Atomic POS order commit with SELECT FOR UPDATE balance locking",
    })
    .input(posOrderCommitInput)
    .output(posOrderCommitOutput),
  refund: oc
    .route({
      method: "POST",
      path: "/pos/orders/refund",
      summary: "Process full or partial POS order refund with proportional points recalculation",
    })
    .input(posOrderRefundInput)
    .output(posOrderRefundOutput),
  shiftClose: oc
    .route({
      method: "POST",
      path: "/pos/shifts/close",
      summary: "Close POS shift and run financial Z-report reconciliation with 1C",
    })
    .input(posShiftCloseInput)
    .output(posShiftCloseOutput),
  listReconciliations: oc
    .route({
      method: "GET",
      path: "/pos/shifts/reconciliations",
      summary: "List POS shift reconciliations with optional shift filter",
    })
    .input(posListReconciliationsInput)
    .output(posListReconciliationsOutput),
  catalogSync: oc
    .route({
      method: "POST",
      path: "/pos/catalog/sync",
      summary: "Batch sync 1C nomenclature catalog, prices, and stock balances",
    })
    .input(posCatalogSyncInput)
    .output(posCatalogSyncOutput),
  otpRequest: oc
    .route({
      method: "POST",
      path: "/pos/otp/request",
      summary: "Request 4-digit OTP via WhatsApp for bonus redemption",
    })
    .input(posOtpRequestInput)
    .output(posOtpRequestOutput),
  otpVerify: oc
    .route({
      method: "POST",
      path: "/pos/otp/verify",
      summary: "Verify 4-digit OTP code on cash register",
    })
    .input(posOtpVerifyInput)
    .output(posOtpVerifyOutput),
  listMarginGroups: oc
    .route({
      method: "GET",
      path: "/pos/margin-groups",
      summary: "List margin groups with multipliers, product counts, and minimum earn threshold",
    })
    .output(posListMarginGroupsOutput),
  getBonusRulesOverview: oc
    .route({
      method: "GET",
      path: "/pos/bonus-rules",
      summary: "Get bonus rules overview including margin groups, loyalty tiers, and workspace limits",
    })
    .output(posBonusRulesOverviewOutput),
  updateBonusRulesConfig: oc
    .route({
      method: "PATCH",
      path: "/pos/bonus-rules",
      summary: "Update bonus rules configuration (owner only) with audit logging",
    })
    .input(posUpdateBonusRulesConfigInput)
    .output(posBonusRulesOverviewOutput),
  assignMarginGroup: oc
    .route({
      method: "POST",
      path: "/pos/catalog/margin-group",
      summary: "Bulk assign margin group to products by SKU (owner only)",
    })
    .input(posAssignMarginGroupInput)
    .output(posAssignMarginGroupOutput),
};
