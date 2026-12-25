import { describe, expect, it } from "vitest";
import {
  formatBalanceMessage,
  formatBudgetAlertMessage,
  formatDailyReportMessage,
  formatExpiryWarningMessage,
  formatOtpMessage,
  formatReceiptMessage,
  formatTierUpgradeMessage,
} from "./templates.ts";

describe("Шаблоны сообщений WhatsApp («Домашний доктор»)", () => {
  describe("formatReceiptMessage", () => {
    it("корректно форматирует чек без имени покупателя", () => {
      const message = formatReceiptMessage({
        receiptNumber: "1042",
        totalPaidKzt: 15000,
        discountKzt: 2000,
        earnedCashbackKzt: 390,
        newBalanceKzt: 1390,
      });

      expect(message).toBe(
        [
          "🏥 «Домашний доктор»",
          "Чек №1042",
          "Сумма покупки: 15000 ₸",
          "Скидка бонусами: 2000 ₸",
          "Начислено кешбэка 3%: +390 ₸",
          "Ваш баланс: 1390 ₸",
          "Спасибо за покупку! 1 бонус = 1 тенге.",
        ].join("\n"),
      );
    });

    it("корректно форматирует чек с персонализированным обращением по имени", () => {
      const message = formatReceiptMessage({
        customerName: "Айгуль",
        receiptNumber: "1043",
        totalPaidKzt: 8500.4,
        discountKzt: 500,
        earnedCashbackKzt: 240,
        newBalanceKzt: 1240,
      });

      expect(message).toContain("🏥 «Домашний доктор»");
      expect(message).toContain("Здравствуйте, Айгуль!");
      expect(message).toContain("Чек №1043");
      expect(message).toContain("Сумма покупки: 8500 ₸");
      expect(message).toContain("Скидка бонусами: 500 ₸");
      expect(message).toContain("Начислено кешбэка 3%: +240 ₸");
      expect(message).toContain("Ваш баланс: 1240 ₸");
      expect(message).toContain("Спасибо за покупку! 1 бонус = 1 тенге.");
    });

    it("округляет копейки до целых тенге", () => {
      const message = formatReceiptMessage({
        receiptNumber: "999",
        totalPaidKzt: 1234.56,
        discountKzt: 100.2,
        earnedCashbackKzt: 37.04,
        newBalanceKzt: 250.9,
      });

      expect(message).toContain("Сумма покупки: 1235 ₸");
      expect(message).toContain("Скидка бонусами: 100 ₸");
      expect(message).toContain("Начислено кешбэка 3%: +37 ₸");
      expect(message).toContain("Ваш баланс: 251 ₸");
    });

    it("использует фактическую ставку кешбэка уровня клиента", () => {
      const message = formatReceiptMessage({
        receiptNumber: "2001",
        totalPaidKzt: 10000,
        discountKzt: 0,
        earnedCashbackKzt: 500,
        newBalanceKzt: 500,
        cashbackRatePercent: 5,
      });

      expect(message).toContain("Начислено кешбэка 5%: +500 ₸");
    });
  });

  describe("formatBalanceMessage", () => {
    it("формирует ответ о балансе бонусов с пояснением о лимите списания по умолчанию (15%)", () => {
      const message = formatBalanceMessage(2500);

      expect(message).toBe(
        [
          "🏥 «Домашний доктор»",
          "Ваш бонусный баланс: 2500 ₸",
          "Вы можете оплатить бонусами до 15% стоимости любой медтехники и ортопедии.",
        ].join("\n"),
      );
    });

    it("поддерживает переданный лимит списания", () => {
      const message = formatBalanceMessage(2500, 20);
      expect(message).toContain("до 20% стоимости");
    });
  });

  describe("formatOtpMessage", () => {
    it("формирует сообщение с OTP-кодом и стандартным TTL 120 сек", () => {
      const message = formatOtpMessage("4821");

      expect(message).toBe(
        [
          "🏥 «Домашний доктор»",
          "Код подтверждения списания бонусов: 4821",
          "Действителен 120 сек. Не сообщайте никому, кроме кассира.",
        ].join("\n"),
      );
    });

    it("поддерживает кастомное время жизни TTL в секундах", () => {
      const message = formatOtpMessage("1234", 60);

      expect(message).toContain("Код подтверждения списания бонусов: 1234");
      expect(message).toContain("Действителен 60 сек.");
    });
  });

  describe("formatDailyReportMessage", () => {
    it("формирует вечерний отчет владельцу аптеки", () => {
      const message = formatDailyReportMessage({
        date: "22.12.2026",
        totalRevenueKzt: 245000,
        totalBonusDiscountKzt: 18500,
        receiptCount: 38,
        newCustomersCount: 6,
      });

      expect(message).toBe(
        [
          "📊 Вечерний отчет «Домашний доктор» за 22.12.2026",
          "💰 Выручка кассы: 245000 ₸",
          "🎁 Скидки бонусами: 18500 ₸",
          "🧾 Количество чеков: 38",
          "👥 Новых клиентов: 6",
        ].join("\n"),
      );
    });
  });

  describe("formatExpiryWarningMessage", () => {
    it("формирует предупреждение о сгорании бонусов за 14 дней", () => {
      const message = formatExpiryWarningMessage({
        amountKzt: 500,
        daysLeft: 14,
        expiresAtLabel: "05.01.2027",
      });

      expect(message).toBe(
        [
          "🏥 «Домашний доктор»",
          "⏳ 500 ₸ бонусов сгорит через 14 дн. (до 05.01.2027).",
          "Успейте воспользоваться ими при следующей покупке!",
        ].join("\n"),
      );
    });

    it("добавляет персональное приветствие по имени", () => {
      const message = formatExpiryWarningMessage({
        customerName: "Марат",
        amountKzt: 120,
        daysLeft: 14,
        expiresAtLabel: "01.02.2027",
      });
      expect(message).toContain("Здравствуйте, Марат!");
    });
  });

  describe("formatTierUpgradeMessage", () => {
    it("формирует поздравление с повышением уровня", () => {
      const message = formatTierUpgradeMessage({
        tierName: "Друг Доктора",
        cashbackRatePercent: 5,
      });

      expect(message).toBe(
        [
          "🏥 «Домашний доктор»",
          "🎉 Поздравляем! Вам присвоен уровень «Друг Доктора».",
          "Теперь вы получаете кешбэк 5% с каждой покупки.",
        ].join("\n"),
      );
    });
  });

  describe("formatBudgetAlertMessage", () => {
    it("формирует критический алерт владельцу", () => {
      const message = formatBudgetAlertMessage({
        level: "CRITICAL",
        date: "22.12.2026",
        ratioPercent: 3.2,
        totalRevenueKzt: 245000,
        totalBonusDiscountKzt: 7840,
      });

      expect(message).toBe(
        [
          "🚨 КРИТИЧНО: бюджет бонусной программы «Домашний доктор» за 22.12.2026",
          "Расход бонусов / выручка: 3.2%",
          "Выручка: 245000 ₸, скидки бонусами: 7840 ₸",
        ].join("\n"),
      );
    });

    it("формирует предупреждающий алерт владельцу", () => {
      const message = formatBudgetAlertMessage({
        level: "WARNING",
        date: "22.12.2026",
        ratioPercent: 2.6,
        totalRevenueKzt: 245000,
        totalBonusDiscountKzt: 6370,
      });
      expect(message).toContain("⚠️ Предупреждение");
    });
  });
});
