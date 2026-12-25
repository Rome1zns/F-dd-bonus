import { oc } from "@orpc/contract";
import { z } from "zod";

export const dashboardPeriod = z.enum(["day", "week", "month"]);

export const dashboardMetricsOutput = z.object({
  period: dashboardPeriod,
  rangeStart: z.string(),
  rangeEnd: z.string(),
  cards: z.object({
    earned: z.number().int(),
    redeemed: z.number().int(),
    outstandingBalance: z.number().int(),
    activeCustomers: z.number().int(),
  }),
  series: z.array(
    z.object({
      bucket: z.string(),
      label: z.string(),
      earned: z.number().int(),
      redeemed: z.number().int(),
    }),
  ),
});

export const dashboard = {
  metrics: oc
    .route({
      method: "GET",
      path: "/dashboard/metrics",
      summary: "Метрики дашборда бонусной системы за период",
    })
    .input(z.object({ period: dashboardPeriod }))
    .output(dashboardMetricsOutput),
};
