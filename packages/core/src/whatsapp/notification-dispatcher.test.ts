import { describe, expect, it, vi } from "vitest";
import { BaileysClient } from "./baileys-client.ts";
import {
  WhatsAppNotificationDispatcher,
  createWhatsAppNotificationDispatcher,
} from "./notification-dispatcher.ts";

describe("WhatsAppNotificationDispatcher", () => {
  it("создается через конструктор и фабричную функцию", () => {
    const dispatcher1 = new WhatsAppNotificationDispatcher();
    expect(dispatcher1.client).toBeInstanceOf(BaileysClient);

    const customClient = new BaileysClient({ botUrl: "http://localhost:4000" });
    const dispatcher2 = createWhatsAppNotificationDispatcher(customClient);
    expect(dispatcher2.client).toBe(customClient);
  });

  describe("sendAsync (неблокирующая фоновая отправка)", () => {
    it("немедленно возвращает управление без блокировки кассы", async () => {
      let sendCalled = false;
      let resolvePromise: (val: unknown) => void = () => {};

      const mockSendText = vi.fn().mockImplementation(() => {
        sendCalled = true;
        return new Promise((resolve) => {
          resolvePromise = resolve;
        });
      });

      const mockClient = {
        sendText: mockSendText,
      } as unknown as BaileysClient;

      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      // Вызываем sendAsync
      const returnValue = dispatcher.sendAsync("+77051234567", "Тестовый чек");

      // Метод обязан синхронно вернуть void (undefined)
      expect(returnValue).toBeUndefined();

      // Проверяем, что промис был запущен в микротаске
      await Promise.resolve();
      expect(sendCalled).toBe(true);
      expect(mockSendText).toHaveBeenCalledWith("+77051234567", "Тестовый чек");

      // Разрешаем подвисший вызов
      resolvePromise({ success: true, durationMs: 10 });
    });

    it("не выбрасывает ошибку при отказе sendText в фоне", async () => {
      const mockSendText = vi.fn().mockRejectedValue(new Error("Сетевой сбой"));
      const mockClient = {
        sendText: mockSendText,
      } as unknown as BaileysClient;

      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      expect(() => {
        dispatcher.sendAsync("+77051234567", "Тест ошибки");
      }).not.toThrow();

      // Дожидаемся завершения микротаски
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockSendText).toHaveBeenCalled();
    });
  });

  describe("notifyReceipt", () => {
    it("форматирует чек и отправляет его неблокирующим образом", async () => {
      let sentPhone = "";
      let sentText = "";

      const mockSendText = vi
        .fn()
        .mockImplementation((phone: string, text: string) => {
          sentPhone = phone;
          sentText = text;
          return Promise.resolve({ success: true, durationMs: 5 });
        });

      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      dispatcher.notifyReceipt("+77051112233", {
        customerName: "Руслан",
        receiptNumber: "2055",
        totalPaidKzt: 12000,
        discountKzt: 1000,
        earnedCashbackKzt: 330,
        newBalanceKzt: 830,
      });

      // Даем микротаске выполниться
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 5));

      expect(mockSendText).toHaveBeenCalledTimes(1);
      expect(sentPhone).toBe("+77051112233");
      expect(sentText).toContain("🏥 «Домашний доктор»");
      expect(sentText).toContain("Здравствуйте, Руслан!");
      expect(sentText).toContain("Чек №2055");
      expect(sentText).toContain("Сумма покупки: 12000 ₸");
      expect(sentText).toContain("Скидка бонусами: 1000 ₸");
      expect(sentText).toContain("Начислено кешбэка 3%: +330 ₸");
      expect(sentText).toContain("Ваш баланс: 830 ₸");
    });
  });

  describe("notifyOtp", () => {
    it("отправляет OTP-код клиенту и возвращает результат ожидания кассира", async () => {
      const mockSendText = vi.fn().mockResolvedValue({
        success: true,
        sentTo: "+77019876543",
        text: "текст",
        durationMs: 40,
      });

      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      const result = await dispatcher.notifyOtp("+77019876543", "7391");

      expect(result.success).toBe(true);
      expect(result.sentTo).toBe("+77019876543");
      expect(mockSendText).toHaveBeenCalledWith(
        "+77019876543",
        expect.stringContaining("Код подтверждения списания бонусов: 7391"),
      );
      expect(mockSendText).toHaveBeenCalledWith(
        "+77019876543",
        expect.stringContaining("Действителен 120 сек."),
      );
    });
  });

  describe("notifyDailyReport", () => {
    it("отправляет вечерний отчет владельцу аптеки", async () => {
      const mockSendText = vi.fn().mockResolvedValue({
        success: true,
        sentTo: "+77071234567",
        durationMs: 30,
      });

      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      const reportData = {
        date: "22.12.2026",
        totalRevenueKzt: 310000,
        totalBonusDiscountKzt: 24000,
        receiptCount: 52,
        newCustomersCount: 9,
      };

      const result = await dispatcher.notifyDailyReport("+77071234567", reportData);

      expect(result.success).toBe(true);
      expect(mockSendText).toHaveBeenCalledWith(
        "+77071234567",
        expect.stringContaining("📊 Вечерний отчет «Домашний доктор» за 22.12.2026"),
      );
      expect(mockSendText).toHaveBeenCalledWith(
        "+77071234567",
        expect.stringContaining("💰 Выручка кассы: 310000 ₸"),
      );
    });
  });

  describe("notifyBalance и notifyBalanceAsync", () => {
    it("notifyBalance асинхронно отправляет информацию о балансе", async () => {
      const mockSendText = vi.fn().mockResolvedValue({
        success: true,
        sentTo: "+77050001122",
        durationMs: 15,
      });

      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      const result = await dispatcher.notifyBalance("+77050001122", 1500);

      expect(result.success).toBe(true);
      expect(mockSendText).toHaveBeenCalledWith(
        "+77050001122",
        expect.stringContaining("Ваш бонусный баланс: 1500 ₸"),
      );
    });

    it("notifyBalanceAsync отправляет баланс в фоне", async () => {
      const mockSendText = vi.fn().mockResolvedValue({ success: true, durationMs: 5 });
      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      dispatcher.notifyBalanceAsync("+77050001122", 3200);
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 5));

      expect(mockSendText).toHaveBeenCalledWith(
        "+77050001122",
        expect.stringContaining("Ваш бонусный баланс: 3200 ₸"),
      );
    });
  });

  describe("notifyExpiryWarningAsync", () => {
    it("отправляет предупреждение о сгорании бонусов в фоне", async () => {
      const mockSendText = vi.fn().mockResolvedValue({ success: true, durationMs: 5 });
      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      dispatcher.notifyExpiryWarningAsync("+77050001122", {
        amountKzt: 500,
        daysLeft: 14,
        expiresAtLabel: "05.01.2027",
      });
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 5));

      expect(mockSendText).toHaveBeenCalledWith(
        "+77050001122",
        expect.stringContaining("500 ₸ бонусов сгорит через 14 дн."),
      );
    });
  });

  describe("notifyTierUpgradeAsync", () => {
    it("отправляет поздравление с повышением уровня в фоне", async () => {
      const mockSendText = vi.fn().mockResolvedValue({ success: true, durationMs: 5 });
      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      dispatcher.notifyTierUpgradeAsync("+77050001122", {
        tierName: "Друг Доктора",
        cashbackRatePercent: 5,
      });
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 5));

      expect(mockSendText).toHaveBeenCalledWith(
        "+77050001122",
        expect.stringContaining("уровень «Друг Доктора»"),
      );
    });
  });

  describe("notifyBudgetAlert", () => {
    it("отправляет владельцу алерт о бюджете и возвращает результат", async () => {
      const mockSendText = vi.fn().mockResolvedValue({
        success: true,
        sentTo: "+77011112233",
        durationMs: 20,
      });
      const mockClient = { sendText: mockSendText } as unknown as BaileysClient;
      const dispatcher = new WhatsAppNotificationDispatcher(mockClient);

      const result = await dispatcher.notifyBudgetAlert("+77011112233", {
        level: "CRITICAL",
        date: "22.12.2026",
        ratioPercent: 3.2,
        totalRevenueKzt: 245000,
        totalBonusDiscountKzt: 7840,
      });

      expect(result.success).toBe(true);
      expect(mockSendText).toHaveBeenCalledWith(
        "+77011112233",
        expect.stringContaining("🚨 КРИТИЧНО"),
      );
    });
  });
});
