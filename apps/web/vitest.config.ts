import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
    environment: "node",
    // Live-DB e2e tests under flows/ share a memoized pg pool via
    // _helpers.getTestDb. Sequential file execution keeps the cache
    // load-bearing and avoids races on drizzle migrations.
    fileParallelism: false,
  },
});
