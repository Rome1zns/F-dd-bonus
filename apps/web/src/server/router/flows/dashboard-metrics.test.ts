import { describe, expect, it } from "vitest";
import { createRouterClient } from "@orpc/server";
import { router } from "../index";
import { E2E_ENABLED, getTestDb, TEST_DB_URL } from "./_helpers";

// Нужна живая БД (TEST_DATABASE_URL); без неё тест пропускается.
// Чистая логика окон/корзин покрыта в packages/core/src/loyalty/dashboard-metrics.test.ts.
describe.skipIf(!E2E_ENABLED)("dashboard.metrics", () => {
  it("возвращает полный ряд корзин для каждого периода", async () => {
    if (TEST_DB_URL) await getTestDb(TEST_DB_URL);
    const request = new Request("http://localhost:3000/api/v1/dashboard/metrics");
    const client = createRouterClient(router, {
      context: {
        request,
        headers: request.headers,
        trustedUser: {
          id: "usr_consultant_test",
          email: "consultant@domdoctor.kz",
          role: "member",
          actorKind: "user",
          scopes: ["*"],
          rateLimitRps: null,
        },
      },
    });
    for (const [period, n] of [["day", 24], ["week", 7], ["month", 30]] as const) {
      const res = await client.dashboard.metrics({ period });
      expect(res.period).toBe(period);
      expect(res.series).toHaveLength(n);
      expect(res.cards.earned).toBeGreaterThanOrEqual(0);
    }
  });
});
