import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handle = vi.fn();
const sendAsync = vi.fn();
vi.mock("@/lib/db", () => ({ db: () => ({}) }));
vi.mock("@offerkit/core/whatsapp", () => ({
  handleInboundWhatsAppMessage: (...a: unknown[]) => handle(...a),
  WhatsAppNotificationDispatcher: class {
    sendAsync = sendAsync;
  },
}));

import { POST } from "./route.ts";

function req(body: unknown, key?: string): Request {
  return new Request("http://localhost/api/v1/whatsapp/inbound", {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { "x-admin-key": key } : {}) },
    body: JSON.stringify(body),
  });
}

describe("POST /api/v1/whatsapp/inbound", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env["BAILEYS_API_KEY"] = "secret";
  });
  afterEach(() => {
    delete process.env["BAILEYS_API_KEY"];
  });

  it("503 без BAILEYS_API_KEY", async () => {
    delete process.env["BAILEYS_API_KEY"];
    expect((await POST(req({ from: "1", text: "x" }, "secret"))).status).toBe(503);
  });
  it("401 при неверном или отсутствующем ключе", async () => {
    expect((await POST(req({ from: "1", text: "x" }, "bad"))).status).toBe(401);
    expect((await POST(req({ from: "1", text: "x" }))).status).toBe(401);
  });
  it("400 при невалидном теле", async () => {
    expect((await POST(req({ from: "1" }, "secret"))).status).toBe(400);
  });
  it("handled: отправляет ответ", async () => {
    handle.mockResolvedValue({ handled: true, reply: "ок" });
    const res = await POST(req({ from: "77001112233", text: "отчет" }, "secret"));
    expect(await res.json()).toEqual({ handled: true });
    expect(sendAsync).toHaveBeenCalledWith("77001112233", "ок");
  });
  it("not handled: ничего не отправляет", async () => {
    handle.mockResolvedValue({ handled: false });
    const res = await POST(req({ from: "77001112233", text: "привет" }, "secret"));
    expect(await res.json()).toEqual({ handled: false });
    expect(sendAsync).not.toHaveBeenCalled();
  });
});
