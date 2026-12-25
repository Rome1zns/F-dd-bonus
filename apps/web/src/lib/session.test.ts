import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});

vi.mock("react", () => ({ cache: <T,>(fn: T) => fn }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => redirect(u) }));
vi.mock("@/lib/auth", () => ({ auth: () => ({ api: { getSession } }) }));

import { getDashboardRole, requireOwnerSession } from "./session";

beforeEach(() => {
  getSession.mockReset();
  redirect.mockClear();
});

describe("requireOwnerSession", () => {
  it("без сессии -> /sign-in", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireOwnerSession("/rules")).rejects.toThrow("REDIRECT:/sign-in");
  });

  it("консультант -> /dashboard", async () => {
    getSession.mockResolvedValue({ user: { role: "member" } });
    await expect(requireOwnerSession("/webhooks")).rejects.toThrow("REDIRECT:/dashboard");
  });

  it("владелец проходит", async () => {
    const s = { user: { role: "admin" } };
    getSession.mockResolvedValue(s);
    await expect(requireOwnerSession("/settings/users")).resolves.toBe(s);
  });

  it("роль по умолчанию — member", () => {
    expect(getDashboardRole({ user: {} } as never)).toBe("member");
  });
});
