import { implement, ORPCError } from "@orpc/server";
import { contract } from "@offerkit/contract/router";
import {
  adjustMemberBalance,
  getAdminCustomerDetail,
  listAdminCustomers,
  setMemberFrozen,
} from "@offerkit/core/loyalty";
import type { RequestContext } from "@/server/context";
import { db } from "@/lib/db";
import { requireSession } from "@/server/middleware/auth";
import { requireOwner } from "@/server/middleware/owner";

const os = implement(contract).$context<RequestContext>();

function fail(code: string, message: string): never {
  throw new ORPCError(code.endsWith("_not_found") ? "NOT_FOUND" : "BAD_REQUEST", { message });
}

// list/detail: доступны Владельцу и Консультанту.
const list = os.customerAdmin.list.use(requireSession).handler(async ({ input }) => {
  return listAdminCustomers(db(), {
    ...(input.search === undefined ? {} : { search: input.search }),
    page: input.page,
    limit: input.limit,
  });
});

const detail = os.customerAdmin.detail.use(requireSession).handler(async ({ input }) => {
  const r = await getAdminCustomerDetail(db(), input.customerId);
  if (!r.ok) return fail(r.code, r.message);
  return { customer: r.customer, receipts: r.receipts, transactions: r.transactions };
});

// setFrozen/adjust: только Владелец.
const setFrozen = os.customerAdmin.setFrozen
  .use(requireSession)
  .use(requireOwner)
  .handler(async ({ input }) => {
    const r = await setMemberFrozen(db(), input);
    if (!r.ok) return fail(r.code, r.message);
    return { memberId: r.memberId, isFrozen: r.isFrozen };
  });

const adjust = os.customerAdmin.adjust
  .use(requireSession)
  .use(requireOwner)
  .handler(async ({ input }) => {
    const r = await adjustMemberBalance(db(), {
      memberId: input.memberId,
      delta: input.delta,
      reason: input.reason,
      ...(input.comment === undefined ? {} : { comment: input.comment }),
    });
    if (!r.ok) return fail(r.code, r.message);
    return { transactionId: r.transactionId, balance: r.balance };
  });

export const customerAdminRouter = { list, detail, setFrozen, adjust };
