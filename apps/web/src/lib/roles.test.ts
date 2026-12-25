import { describe, expect, it } from "vitest";
import { canAccessPath, isOwner, roleLabel } from "./roles";
import { dashboardSections } from "@/components/dashboard/sections";

describe("roles", () => {
  it("подписи ролей", () => {
    expect(roleLabel("admin")).toBe("Владелец / Администратор");
    expect(roleLabel("member")).toBe("Консультант");
    expect(`${roleLabel("admin")}${roleLabel("member")}`).not.toMatch(/менеджер/i);
  });

  it("isOwner", () => {
    expect(isOwner("admin")).toBe(true);
    expect(isOwner("member")).toBe(false);
  });

  it("владелец видит всё", () => {
    for (const p of ["/settings/users", "/webhooks", "/rules/new", "/integrations", "/anything"]) {
      expect(canAccessPath("admin", p)).toBe(true);
    }
  });

  it("консультант: разрешённые разделы", () => {
    for (const p of ["/dashboard", "/customers", "/customers/abc", "/orders", "/redemptions", "/insights", "/customers/?q=1"]) {
      expect(canAccessPath("member", p)).toBe(true);
    }
  });

  it("консультант: закрытые разделы", () => {
    for (const p of [
      "/settings", "/settings/users", "/settings/api-keys", "/webhooks", "/webhooks/1", "/rules",
      "/integrations", "/campaigns", "/vouchers", "/rewards", "/segments", "/events", "/loyalty",
      "/referrals", "/customersX", "/unknown",
    ]) {
      expect(canAccessPath("member", p)).toBe(false);
    }
  });

  it("меню консультанта не содержит настроек", () => {
    const hrefs = dashboardSections.flatMap((s) => s.items.map((i) => i.href)).filter((h) => canAccessPath("member", h));
    expect(hrefs).toEqual(["/dashboard", "/customers", "/orders"]);
  });
});
