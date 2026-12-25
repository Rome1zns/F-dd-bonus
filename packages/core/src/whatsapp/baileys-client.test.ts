import { describe, expect, it, vi } from "vitest";
import { BaileysClient, createBaileysClient } from "./baileys-client.ts";

describe("BaileysClient", () => {
  it("инициализируется с параметрами по умолчанию", () => {
    const client = new BaileysClient();
    expect(client.botUrl).toBe("http://home_doctor_bot_app:3000");
    expect(client.apiKey).toBe(process.env["BAILEYS_API_KEY"] ?? "");
    expect(client.timeoutMs).toBe(3000);
    expect(client.maxRetries).toBe(2);
  });

  it("убирает замыкающий слэш из botUrl и принимает кастомные опции", () => {
    const client = createBaileysClient({
      botUrl: "http://localhost:3001///",
      apiKey: "custom-key-123",
      timeoutMs: 1500,
      maxRetries: 3,
    });
    expect(client.botUrl).toBe("http://localhost:3001");
    expect(client.apiKey).toBe("custom-key-123");
    expect(client.timeoutMs).toBe(1500);
    expect(client.maxRetries).toBe(3);
  });

  describe("sendText", () => {
    it("автонормализует казахстанский номер телефона (+77...) и успешно отправляет на /admin/send", async () => {
      let requestedUrl = "";
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: unknown = null;

      const mockFetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        requestedUrl = url;
        capturedHeaders = init?.headers as Record<string, string>;
        capturedBody = JSON.parse(init?.body as string);

        return Promise.resolve(
          new Response(JSON.stringify({ status: "sent" }), {
            status: 200,
            statusText: "OK",
            headers: { "Content-Type": "application/json" },
          }),
        );
      });

      const client = new BaileysClient({
        customFetch: mockFetch,
        apiKey: "secret-test-key",
      });

      const result = await client.sendText("8 (705) 123-45-67", " Ваш бонусный чек: 500 KZT ");

      expect(result.success).toBe(true);
      expect(result.sentTo).toBe("+77051234567");
      expect(result.text).toBe("Ваш бонусный чек: 500 KZT");
      expect(result.statusCode).toBe(200);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);

      expect(requestedUrl).toBe("http://home_doctor_bot_app:3000/admin/send");
      expect(capturedHeaders["x-admin-key"]).toBe("secret-test-key");
      expect(capturedHeaders["Authorization"]).toBe("Bearer secret-test-key");
      expect(capturedHeaders["Content-Type"]).toBe("application/json");
      expect(capturedBody).toEqual({
        to: "+77051234567",
        text: "Ваш бонусный чек: 500 KZT",
      });
    });

    it("при возврате 404 на /admin/send переключается на фоллбэк /api/send-message", async () => {
      const urlsCalled: string[] = [];

      const mockFetch = vi.fn().mockImplementation((url: string) => {
        urlsCalled.push(url);
        if (url.endsWith("/admin/send")) {
          return Promise.resolve(new Response("Not Found", { status: 404, statusText: "Not Found" }));
        }
        return Promise.resolve(
          new Response(JSON.stringify({ success: true }), {
            status: 200,
            statusText: "OK",
          }),
        );
      });

      const client = new BaileysClient({ customFetch: mockFetch });
      const result = await client.sendText("+77019876543", "Тест фоллбэка");

      expect(result.success).toBe(true);
      expect(result.sentTo).toBe("+77019876543");
      expect(urlsCalled).toEqual([
        "http://home_doctor_bot_app:3000/admin/send",
        "http://home_doctor_bot_app:3000/api/send-message",
      ]);
    });

    it("НИКОГДА не выбрасывает исключение при невалидном номере телефона", async () => {
      const client = new BaileysClient();
      const result = await client.sendText("не_телефон_123", "Привет");

      expect(result.success).toBe(false);
      expect(result.sentTo).toBe("не_телефон_123");
      expect(result.error).toContain("Номер телефона содержит недопустимые символы");
    });

    it("возвращает ошибку при пустом тексте сообщения", async () => {
      const client = new BaileysClient();
      const result = await client.sendText("+77011112233", "   ");

      expect(result.success).toBe(false);
      expect(result.sentTo).toBe("+77011112233");
      expect(result.error).toBe("Текст сообщения не может быть пустым");
    });

    it("повторяет запросы при 5xx ошибке и возвращает ошибку без падения", async () => {
      let attemptsCount = 0;
      const mockFetch = vi.fn().mockImplementation(() => {
        attemptsCount++;
        return Promise.resolve(
          new Response("Internal Server Error", {
            status: 503,
            statusText: "Service Unavailable",
          }),
        );
      });

      const client = new BaileysClient({
        customFetch: mockFetch,
        maxRetries: 2,
      });

      const result = await client.sendText("+77011112233", "Сообщение для сбойного сервера");

      expect(result.success).toBe(false);
      expect(result.statusCode).toBe(503);
      expect(result.error).toContain("503");
      // 1 первоначальная попытка + 2 ретрая = 3 попытки
      expect(attemptsCount).toBe(3);
    });

    it("не делает повторных попыток при клиентских ошибках 400 или 401", async () => {
      let attemptsCount = 0;
      const mockFetch = vi.fn().mockImplementation(() => {
        attemptsCount++;
        return Promise.resolve(
          new Response("Unauthorized", {
            status: 401,
            statusText: "Unauthorized",
          }),
        );
      });

      const client = new BaileysClient({
        customFetch: mockFetch,
        maxRetries: 2,
      });

      const result = await client.sendText("+77011112233", "Тест 401");

      expect(result.success).toBe(false);
      expect(result.statusCode).toBe(401);
      expect(attemptsCount).toBe(1);
    });

    it("обрабатывает сетевой сбой и возвращает success: false без выброса исключения", async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error("ECONNREFUSED: соединение отклонено"));

      const client = new BaileysClient({
        customFetch: mockFetch,
        maxRetries: 1,
      });

      const result = await client.sendText("+77011112233", "Сообщение");

      expect(result.success).toBe(false);
      expect(result.error).toContain("ECONNREFUSED");
    });
  });

  describe("checkHealth", () => {
    it("возвращает status: 'ok' при успешном ответе /health", async () => {
      const mockFetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ channel: "baileys", env: "production" }), {
          status: 200,
          statusText: "OK",
          headers: { "Content-Type": "application/json" },
        }),
      );

      const client = new BaileysClient({ customFetch: mockFetch });
      const health = await client.checkHealth();

      expect(health.status).toBe("ok");
      expect(health.channel).toBe("baileys");
      expect(health.env).toBe("production");
    });

    it("возвращает status: 'error' при HTTP-ошибке", async () => {
      const mockFetch = vi.fn().mockResolvedValue(
        new Response("Service Down", { status: 500, statusText: "Internal Error" }),
      );

      const client = new BaileysClient({ customFetch: mockFetch });
      const health = await client.checkHealth();

      expect(health.status).toBe("error");
      expect(health.error).toContain("HTTP 500");
    });

    it("возвращает status: 'error' при сетевой недоступности бота", async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error("Network timeout"));

      const client = new BaileysClient({ customFetch: mockFetch });
      const health = await client.checkHealth();

      expect(health.status).toBe("error");
      expect(health.error).toContain("Network timeout");
    });
  });
});
