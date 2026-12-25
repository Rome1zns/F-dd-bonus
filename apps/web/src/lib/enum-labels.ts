import type { useGT } from "gt-next/client";

type Gt = ReturnType<typeof useGT>;

export function campaignTypeLabel(type: string, gt: Gt): string {
  switch (type) {
    case "DISCOUNT":
      return gt("Discount");
    case "GIFT_VOUCHERS":
      return gt("Gift vouchers");
    case "LOYALTY_PROGRAM":
      return gt("Loyalty program");
    case "REFERRAL_PROGRAM":
      return gt("Referral program");
    case "PROMOTION":
      return gt("Promotion");
    default:
      return type;
  }
}

export function campaignStatusLabel(status: string, gt: Gt): string {
  switch (status) {
    case "draft":
      return gt("Draft");
    case "active":
      return gt("Active", { $context: "campaign status" });
    case "paused":
      return gt("Paused");
    case "ended":
      return gt("Ended");
    default:
      return status;
  }
}

export function voucherTypeLabel(type: string, gt: Gt): string {
  switch (type) {
    case "DISCOUNT":
      return gt("Discount voucher");
    case "GIFT_CARD":
      return gt("Gift card");
    default:
      return type;
  }
}

export function loyaltyReasonLabel(reason: string, gt: Gt): string {
  switch (reason) {
    case "EARN":
      return gt("Earn");
    case "REDEEM":
      return gt("Redeem", { $context: "loyalty transaction reason" });
    case "ADJUSTMENT":
      return gt("Adjustment");
    case "EXPIRY":
      return gt("Expiry");
    case "ROLLBACK":
      return gt("Rollback");
    default:
      return reason;
  }
}

export function giftCardReasonLabel(reason: string, gt: Gt): string {
  switch (reason) {
    case "CREDIT":
      return gt("Credit");
    case "REDEMPTION":
      return gt("Redemption");
    case "ROLLBACK":
      return gt("Rollback");
    case "ADJUSTMENT":
      return gt("Adjustment");
    default:
      return reason;
  }
}

export function orderStatusLabel(status: string, gt: Gt): string {
  switch (status) {
    case "CREATED":
      return gt("Created", { $context: "order status" });
    case "PAID":
      return gt("Paid");
    case "CANCELED":
      return gt("Canceled");
    case "FULFILLED":
      return gt("Fulfilled");
    default:
      return status;
  }
}

export function redemptionResultLabel(result: string, gt: Gt): string {
  switch (result) {
    case "SUCCESS":
      return gt("Success");
    case "FAILURE":
      return gt("Failure");
    case "ROLLBACK":
      return gt("Rollback");
    default:
      return result;
  }
}

export function ruleAppliesToLabel(appliesTo: string, gt: Gt): string {
  switch (appliesTo) {
    case "voucher":
      return gt("Voucher");
    case "promotion":
      return gt("Promotion");
    case "earn":
      return gt("Earn");
    case "reward":
      return gt("Reward");
    default:
      return appliesTo;
  }
}

export function auditActorLabel(actor: string, gt: Gt): string {
  switch (actor) {
    case "user":
      return gt("User");
    case "api_key":
      return gt("API key");
    case "system":
      return gt("System");
    default:
      return actor;
  }
}

export function webhookStatusLabel(status: string, gt: Gt): string {
  switch (status) {
    case "pending":
      return gt("Pending");
    case "succeeded":
      return gt("Succeeded");
    case "failed":
      return gt("Failed");
    case "dead":
      return gt("Dead");
    default:
      return status;
  }
}

export function emailProviderLabel(provider: string, gt: Gt): string {
  switch (provider) {
    case "resend":
      return "Resend";
    case "log":
      return gt("Log (stdout)");
    default:
      return provider;
  }
}

export function failureReasonLabel(reason: string, gt: Gt): string {
  switch (reason) {
    case "voucher_not_found":
      return gt("Voucher not found");
    case "campaign_inactive":
      return gt("Campaign is not active");
    case "voucher_disabled":
      return gt("This voucher is disabled");
    case "voucher_expired":
      return gt("This voucher has expired");
    case "redemption_limit_reached":
      return gt("This voucher has reached its redemption limit");
    case "per_user_redemption_limit_reached":
      return gt("This customer has reached the per-customer redemption limit");
    case "customer_required":
      return gt("A customer is required");
    case "customer_mismatch":
      return gt("This voucher belongs to a different customer");
    case "validation_failed":
      return gt("Validation rule did not match");
    case "currency_mismatch":
      return gt("The currency does not match the campaign currency");
    case "gift_balance_zero":
      return gt("Gift card has no remaining balance");
    case "no_discount_effect":
      return gt("Voucher does not discount this order");
    case "order_required":
      return gt("An order is required to redeem this voucher");
    case "exclusivity_lost":
      return gt("Skipped due to exclusive voucher");
    case "zero_after_running_total":
      return gt("Order total already zero");
    case "gift_card_stacking_unsupported":
      return gt("Gift cards cannot be stacked with discounts");
    case "rule_error":
      return gt("Validation rule could not be evaluated");
    case "unknown":
      return gt("Unknown");
    default:
      return reason;
  }
}
