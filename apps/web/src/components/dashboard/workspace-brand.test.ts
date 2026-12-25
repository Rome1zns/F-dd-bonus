import { describe, expect, it } from "vitest";
import { workspaceInitial } from "./workspace-brand";

describe("workspaceInitial", () => {
  it("берёт первую букву названия в верхнем регистре", () => {
    expect(workspaceInitial("Домашний доктор")).toBe("Д");
    expect(workspaceInitial("  аптека")).toBe("А");
  });

  it("для пустого названия возвращает запасную букву", () => {
    expect(workspaceInitial("   ")).toBe("W");
  });
});
