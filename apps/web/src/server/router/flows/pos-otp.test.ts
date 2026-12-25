import { beforeEach, describe, expect, it } from "vitest";
import { createRouterClient } from "@orpc/server";
import type { Db } from "@offerkit/db";
import { otpService } from "@offerkit/core/otp";
import { router } from "../index";
import {
  E2E_ENABLED,
  TEST_DB_URL,
  deleteTestKey,
  getTestDb,
  makeClient,
  mintTestKey,
} from "./_helpers";

function createTestClient() {
  const fakeRequest = new Request("http://localhost:3000/api/v1/pos/otp/request", {
    headers: { "Content-Type": "application/json" },
  });

  return createRouterClient(router, {
    context: {
      request: fakeRequest,
      headers: fakeRequest.headers,
      trustedUser: {
        id: "usr_cashier_test",
        email: "cashier@domdoctor.kz",
        role: "admin",
        actorKind: "user",
        scopes: ["*"],
        rateLimitRps: null,
      },
    },
  });
}

describe("POS OTP Endpoints (/pos/otp/request & /pos/otp/verify)", () => {
  const client = createTestClient();
  const TEST_PHONE_RAW = "8 (701) 234-56-78";
  const TEST_PHONE_NORMALIZED = "+77012345678";

  beforeEach(() => {
    otpService.clearAll();
  });

  it("1. Успешный запрос OTP-кода нормализует номер и генерирует активную сессию", async () => {
    const result = await client.pos.otpRequest({
      phone: TEST_PHONE_RAW,
      amountCents: 15_000_00,
    });

    expect(result.ok).toBe(true);
    expect(result.phone).toBe(TEST_PHONE_NORMALIZED);
    expect(result.ttlSeconds).toBe(120);
    expect(result.message).toBe("Код подтверждения отправлен в WhatsApp");

    const session = otpService.getSession(TEST_PHONE_NORMALIZED);
    expect(session).toBeDefined();
    expect(session?.code).toMatch(/^\d{4}$/);
    expect(session?.status).toBe("PENDING");
    expect(session?.attempts).toBe(0);
    expect(session?.maxAttempts).toBe(3);
  });

  it("2. Полный цикл: запрос кода -> неверный код (уменьшение попыток) -> верный код (verified: true)", async () => {
    // Шаг 1: Запрос кода на кассе
    const reqRes = await client.pos.otpRequest({
      phone: TEST_PHONE_RAW,
    });
    expect(reqRes.ok).toBe(true);

    const session = otpService.getSession(TEST_PHONE_NORMALIZED);
    expect(session).toBeDefined();
    if (!session) throw new Error("OTP session missing");
    const correctCode = session.code;

    // Шаг 2: Ввод неверного кода (отличного от сгенерированного)
    const wrongCode = correctCode === "1234" ? "4321" : "1234";
    const wrongRes1 = await client.pos.otpVerify({
      phone: TEST_PHONE_RAW,
      code: wrongCode,
    });

    expect(wrongRes1.ok).toBe(false);
    expect(wrongRes1.verified).toBe(false);
    expect(wrongRes1.status).toBe("PENDING");
    expect(wrongRes1.attemptsLeft).toBe(2);
    expect(wrongRes1.message).toContain("2");

    // Шаг 3: Ввод верного 4-значного проверочного кода
    const successRes = await client.pos.otpVerify({
      phone: TEST_PHONE_RAW,
      code: correctCode,
    });

    expect(successRes.ok).toBe(true);
    expect(successRes.verified).toBe(true);
    expect(successRes.status).toBe("VERIFIED");
    expect(successRes.attemptsLeft).toBe(2);
    expect(successRes.message).toBe("Код успешно подтвержден");

    // Шаг 4: Попытка повторной верификации того же кода блокируется
    const repeatRes = await client.pos.otpVerify({
      phone: TEST_PHONE_RAW,
      code: correctCode,
    });

    expect(repeatRes.ok).toBe(false);
    expect(repeatRes.verified).toBe(false);
    expect(repeatRes.status).toBe("VERIFIED");
  });

  it("3. Блокировка сессии после 3 неверных попыток ввода (MAX_ATTEMPTS_EXCEEDED)", async () => {
    const phone = "87059998877";
    const normalized = "+77059998877";

    await client.pos.otpRequest({ phone });
    const sessionAfterRequest = otpService.getSession(normalized);
    if (!sessionAfterRequest) throw new Error("OTP session missing");
    const correctCode = sessionAfterRequest.code;
    const wrongCode = correctCode === "9999" ? "1111" : "9999";

    // Попытка 1
    const res1 = await client.pos.otpVerify({ phone, code: wrongCode });
    expect(res1.ok).toBe(false);
    expect(res1.attemptsLeft).toBe(2);
    expect(res1.status).toBe("PENDING");

    // Попытка 2
    const res2 = await client.pos.otpVerify({ phone, code: wrongCode });
    expect(res2.ok).toBe(false);
    expect(res2.attemptsLeft).toBe(1);
    expect(res2.status).toBe("PENDING");

    // Попытка 3 - исчерпание лимита
    const res3 = await client.pos.otpVerify({ phone, code: wrongCode });
    expect(res3.ok).toBe(false);
    expect(res3.verified).toBe(false);
    expect(res3.status).toBe("MAX_ATTEMPTS_EXCEEDED");
    expect(res3.attemptsLeft).toBe(0);
    expect(res3.message).toBe("Превышено максимальное количество попыток ввода кода");

    // Попытка 4 даже с верным кодом блокируется
    const res4 = await client.pos.otpVerify({ phone, code: correctCode });
    expect(res4.ok).toBe(false);
    expect(res4.verified).toBe(false);
    expect(res4.status).toBe("MAX_ATTEMPTS_EXCEEDED");
  });

  it("4. Отклоняет невалидный казахстанский номер телефона с ошибкой BAD_REQUEST", async () => {
    await expect(
      client.pos.otpRequest({ phone: "не-номер-телефона" }),
    ).rejects.toThrow();

    await expect(
      client.pos.otpVerify({ phone: "+12025550199", code: "1234" }),
    ).rejects.toThrow();
  });

  it("5. Валидация формата кода: код должен быть ровно 4 символа", async () => {
    await expect(
      client.pos.otpVerify({ phone: TEST_PHONE_RAW, code: "123" }),
    ).rejects.toThrow();

    await expect(
      client.pos.otpVerify({ phone: TEST_PHONE_RAW, code: "12345" }),
    ).rejects.toThrow();
  });
});

describe.skipIf(!E2E_ENABLED)("POS OTP via HTTP/OpenAPI SDK round-trip", () => {
  let token: string | undefined;
  let prefix: string | undefined;
  let db: Db | undefined;

  beforeEach(async () => {
    if (!E2E_ENABLED || !TEST_DB_URL) return;
    ({ db } = await getTestDb(TEST_DB_URL));
    if (!db) throw new Error("DB missing");
    const minted = await mintTestKey(db);
    token = minted.token;
    prefix = minted.prefix;
    otpService.clearAll();
  });

  it("E2E: Выполняет сквозной вызов через makeClient(token)", async () => {
    if (!token) throw new Error("Token missing");
    const e2eClient = makeClient(token);
    const phone = "+77015554433";

    const reqRes = await e2eClient.pos.otpRequest({ phone });
    expect(reqRes.ok).toBe(true);
    expect(reqRes.phone).toBe(phone);

    const session = otpService.getSession(phone);
    if (!session) throw new Error("OTP session missing");

    const verifyRes = await e2eClient.pos.otpVerify({
      phone,
      code: session.code,
    });
    expect(verifyRes.ok).toBe(true);
    expect(verifyRes.verified).toBe(true);
    expect(verifyRes.status).toBe("VERIFIED");

    if (prefix && db) {
      await deleteTestKey(db, prefix);
    }
  });
});
