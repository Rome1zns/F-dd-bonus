import { describe, expect, it } from "vitest";
import {
  auditActorLabel,
  campaignStatusLabel,
  campaignTypeLabel,
  emailProviderLabel,
  failureReasonLabel,
  giftCardReasonLabel,
  loyaltyReasonLabel,
  orderStatusLabel,
  redemptionResultLabel,
  ruleAppliesToLabel,
  voucherTypeLabel,
  webhookStatusLabel,
} from "./enum-labels";

const gt = ((text: string) => `T(${text})`) as unknown as Parameters<typeof campaignTypeLabel>[1];

describe("enum-labels", () => {
  it("maps known enum values via gt and falls back to raw code for unknown", () => {
    expect(campaignTypeLabel("LOYALTY_PROGRAM", gt)).toBe("T(Loyalty program)");
    expect(campaignTypeLabel("UNKNOWN_X", gt)).toBe("UNKNOWN_X");

    expect(campaignStatusLabel("active", gt)).toBe("T(Active)");
    expect(campaignStatusLabel("custom", gt)).toBe("custom");

    expect(voucherTypeLabel("GIFT_CARD", gt)).toBe("T(Gift card)");
    expect(loyaltyReasonLabel("EXPIRY", gt)).toBe("T(Expiry)");
    expect(giftCardReasonLabel("CREDIT", gt)).toBe("T(Credit)");
    expect(orderStatusLabel("FULFILLED", gt)).toBe("T(Fulfilled)");
    expect(redemptionResultLabel("ROLLBACK", gt)).toBe("T(Rollback)");
    expect(ruleAppliesToLabel("earn", gt)).toBe("T(Earn)");
    expect(auditActorLabel("api_key", gt)).toBe("T(API key)");
    expect(webhookStatusLabel("dead", gt)).toBe("T(Dead)");
    expect(emailProviderLabel("resend", gt)).toBe("Resend");
    expect(emailProviderLabel("log", gt)).toBe("T(Log (stdout))");
    expect(failureReasonLabel("voucher_expired", gt)).toBe("T(This voucher has expired)");
    expect(failureReasonLabel("custom_reason", gt)).toBe("custom_reason");
  });
});
