import { call, os } from "@orpc/server";
import { describe, expect, it } from "vitest";
import type { AuthedContext } from "./auth";
import { requireOwner } from "./owner";

const proc = os
  .$context<AuthedContext>()
  .use(requireOwner)
  .handler(() => "ok");

function ctx(role: "admin" | "member"): AuthedContext {
  return {
    headers: new Headers(),
    user: {
      id: "u1",
      email: "u@example.test",
      role,
      actorKind: "user",
      scopes: ["*"],
      rateLimitRps: null,
    },
  } as unknown as AuthedContext;
}

describe("requireOwner", () => {
  it("пропускает владельца / администратора", async () => {
    await expect(call(proc, undefined, { context: ctx("admin") })).resolves.toBe("ok");
  });

  it("запрещает Консультанту (FORBIDDEN)", async () => {
    await expect(call(proc, undefined, { context: ctx("member") })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
