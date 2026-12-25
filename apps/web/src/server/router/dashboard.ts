import { implement } from "@orpc/server";
import { contract } from "@offerkit/contract/router";
import { getDashboardMetrics } from "@offerkit/core/loyalty";
import type { RequestContext } from "@/server/context";
import { db } from "@/lib/db";
import { requireSession } from "@/server/middleware/auth";

const os = implement(contract).$context<RequestContext>();

// Доступно любой авторизованной сессии (Владелец и Консультант).
const metrics = os.dashboard.metrics.use(requireSession).handler(async ({ input }) => {
  return getDashboardMetrics(db(), { period: input.period });
});

export const dashboardRouter = { metrics };
