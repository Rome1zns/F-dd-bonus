import { describe, expect, it } from "vitest";
import { calculateItemizedCashbackRevoke, calculatePosOrderRefund } from "./pos-refund.ts";

describe("calculatePosOrderRefund", () => {
  it("полный возврат чека со списанием и начислением: списанные бонусы не восстанавливаются (Этап 24), кешбэк аннулируется полностью", () => {
    // Чек на 10 000 ₸: скидка бонусами 2 000 ₸, доплата деньгами 8 000 ₸, кешбэк 3% = 240 ₸
    const result = calculatePosOrderRefund({
      orderTotalAmountCents: 10000,
      orderDiscountCents: 2000,
      orderPointsEarned: 240,
      returnAmountCents: 10000,
    });

    expect(result).toEqual({
      // Этап 24: списанные бонусы никогда не восстанавливаются на баланс.
      pointsToRestore: 0,
      cashbackToRevoke: 240,
      refundCashAmountCents: 8000,
      isFullRefund: true,
      remainingOrderAmountCents: 0,
    });
  });

  it("частичный возврат 1 позиции: пропорциональный перерасчет кешбэка с округлением Math.round, бонусы не восстанавливаются", () => {
    // Чек на 10 000 ₸, скидка 2 000 ₸ (20%), кешбэк 240 ₸.
    // Возврат 1 позиции на 3 000 ₸ (30% от чека).
    // pointsPortionOfReturn (внутренний расчет) = Math.round(2000 * 0.3) = 600, но наружу pointsToRestore = 0 (Этап 24)
    // cashbackToRevoke = Math.round(240 * 0.3) = 72
    // refundCashAmount = 3000 - 600 = 2400 (денежная доля возврата учитывает, что часть была оплачена бонусами)
    // remaining = 10000 - 3000 = 7000
    const result = calculatePosOrderRefund({
      orderTotalAmountCents: 10000,
      orderDiscountCents: 2000,
      orderPointsEarned: 240,
      returnAmountCents: 3000,
    });

    expect(result).toEqual({
      pointsToRestore: 0,
      cashbackToRevoke: 72,
      refundCashAmountCents: 2400,
      isFullRefund: false,
      remainingOrderAmountCents: 7000,
    });
  });

  it("последовательные возвраты (сначала 30%, затем остаток 70%): денежный возврат в точности равен сумме, оплаченной деньгами, бонусы не восстанавливаются", () => {
    const orderTotalAmountCents = 10000;
    const orderDiscountCents = 2000;
    const orderPointsEarned = 240;

    // Внутренняя (не возвращаемая наружу) доля чека, оплаченная бонусами и уже
    // учтенная предыдущим возвратом — нужна только для корректного денежного
    // расчета refundCashAmountCents на следующем шаге (previouslyRestoredPoints
    // здесь НЕ равно result.pointsToRestore, которое по Этапу 24 всегда 0).
    const step1PointsPortionOfReturn = 600; // Math.round(2000 * 0.3)

    // Шаг 1: Возврат 3 000 ₸
    const step1 = calculatePosOrderRefund({
      orderTotalAmountCents,
      orderDiscountCents,
      orderPointsEarned,
      returnAmountCents: 3000,
      previouslyRefundedAmountCents: 0,
      previouslyRestoredPoints: 0,
      previouslyRevokedPoints: 0,
    });

    expect(step1).toEqual({
      pointsToRestore: 0,
      cashbackToRevoke: 72,
      refundCashAmountCents: 2400,
      isFullRefund: false,
      remainingOrderAmountCents: 7000,
    });

    // Шаг 2: Возврат оставшихся 7 000 ₸
    const step2 = calculatePosOrderRefund({
      orderTotalAmountCents,
      orderDiscountCents,
      orderPointsEarned,
      returnAmountCents: 7000,
      previouslyRefundedAmountCents: 3000,
      previouslyRestoredPoints: step1PointsPortionOfReturn,
      previouslyRevokedPoints: step1.cashbackToRevoke,
    });

    expect(step2).toEqual({
      pointsToRestore: 0,
      cashbackToRevoke: 168,
      refundCashAmountCents: 5600,
      isFullRefund: true,
      remainingOrderAmountCents: 0,
    });

    // Этап 24: бонусы никогда не восстанавливаются наружу.
    expect(step1.pointsToRestore + step2.pointsToRestore).toBe(0);
    expect(step1.cashbackToRevoke + step2.cashbackToRevoke).toBe(orderPointsEarned);
    // Денежный возврат в сумме равен части чека, оплаченной деньгами.
    expect(step1.refundCashAmountCents + step2.refundCashAmountCents).toBe(
      orderTotalAmountCents - orderDiscountCents,
    );
  });

  it("последовательные возвраты трех некруглых частей: гарантия отсутствия погрешностей на последнем шаге, бонусы не восстанавливаются", () => {
    // Чек на 3 333 ₸, скидка 1 000 ₸, кешбэк 70 ₸
    const orderTotalAmountCents = 3333;
    const orderDiscountCents = 1000;
    const orderPointsEarned = 70;

    // Внутренняя доля чека, оплаченная бонусами, для денежного расчета на
    // следующих шагах (НЕ равна result.pointsToRestore — то всегда 0, Этап 24).
    // pointsPortionOfReturn = Math.round(1000 * (1000 / 3333)) = Math.round(300.03) = 300
    // cashbackToRevoke = Math.round(70 * (1000 / 3333)) = Math.round(21.002) = 21
    const step1 = calculatePosOrderRefund({
      orderTotalAmountCents,
      orderDiscountCents,
      orderPointsEarned,
      returnAmountCents: 1000,
    });
    expect(step1.pointsToRestore).toBe(0);
    expect(step1.cashbackToRevoke).toBe(21);
    expect(step1.isFullRefund).toBe(false);
    expect(step1.remainingOrderAmountCents).toBe(2333);
    const step1PointsPortionOfReturn = 300;

    // Шаг 2: Возврат еще 1 000 ₸
    const step2 = calculatePosOrderRefund({
      orderTotalAmountCents,
      orderDiscountCents,
      orderPointsEarned,
      returnAmountCents: 1000,
      previouslyRefundedAmountCents: 1000,
      previouslyRestoredPoints: step1PointsPortionOfReturn,
      previouslyRevokedPoints: step1.cashbackToRevoke,
    });
    expect(step2.pointsToRestore).toBe(0);
    expect(step2.cashbackToRevoke).toBe(21);
    expect(step2.isFullRefund).toBe(false);
    expect(step2.remainingOrderAmountCents).toBe(1333);
    const step2PointsPortionOfReturn = 300;

    // Шаг 3: Возврат остатка 1 333 ₸ (финальный возврат)
    const step3 = calculatePosOrderRefund({
      orderTotalAmountCents,
      orderDiscountCents,
      orderPointsEarned,
      returnAmountCents: 1333,
      previouslyRefundedAmountCents: 2000,
      previouslyRestoredPoints: step1PointsPortionOfReturn + step2PointsPortionOfReturn,
      previouslyRevokedPoints: step1.cashbackToRevoke + step2.cashbackToRevoke,
    });
    expect(step3.pointsToRestore).toBe(0); // Этап 24: наружу всегда 0
    expect(step3.cashbackToRevoke).toBe(28); // 70 - 42 = 28
    expect(step3.isFullRefund).toBe(true);
    expect(step3.remainingOrderAmountCents).toBe(0);

    // Этап 24: бонусы никогда не восстанавливаются наружу.
    expect(step1.pointsToRestore + step2.pointsToRestore + step3.pointsToRestore).toBe(0);
    expect(step1.cashbackToRevoke + step2.cashbackToRevoke + step3.cashbackToRevoke).toBe(
      orderPointsEarned,
    );
  });

  it("чек без скидки (скидка 0, только кешбэк): баллы не восстанавливаются, кешбэк сгорает пропорционально", () => {
    // Чек 5 000 ₸, скидка 0 ₸, кешбэк 150 ₸
    const result = calculatePosOrderRefund({
      orderTotalAmountCents: 5000,
      orderDiscountCents: 0,
      orderPointsEarned: 150,
      returnAmountCents: 2000,
    });

    expect(result).toEqual({
      pointsToRestore: 0,
      cashbackToRevoke: 60, // 150 * (2000 / 5000) = 60
      refundCashAmountCents: 2000,
      isFullRefund: false,
      remainingOrderAmountCents: 3000,
    });
  });

  it("чек со 100% оплатой деньгами (скидка 0, кешбэк 0): возвращаются только деньги", () => {
    const result = calculatePosOrderRefund({
      orderTotalAmountCents: 5000,
      orderDiscountCents: 0,
      orderPointsEarned: 0,
      returnAmountCents: 5000,
    });

    expect(result).toEqual({
      pointsToRestore: 0,
      cashbackToRevoke: 0,
      refundCashAmountCents: 5000,
      isFullRefund: true,
      remainingOrderAmountCents: 0,
    });
  });

  describe("граничные случаи и валидация", () => {
    it("выбрасывает ошибку при сумме возврата <= 0", () => {
      expect(() =>
        calculatePosOrderRefund({
          orderTotalAmountCents: 5000,
          orderDiscountCents: 1000,
          orderPointsEarned: 120,
          returnAmountCents: 0,
        }),
      ).toThrow("Return amount must be positive");

      expect(() =>
        calculatePosOrderRefund({
          orderTotalAmountCents: 5000,
          orderDiscountCents: 1000,
          orderPointsEarned: 120,
          returnAmountCents: -500,
        }),
      ).toThrow("Return amount must be positive");
    });

    it("выбрасывает понятную ошибку при попытке вернуть больше доступного остатка", () => {
      expect(() =>
        calculatePosOrderRefund({
          orderTotalAmountCents: 10000,
          orderDiscountCents: 2000,
          orderPointsEarned: 240,
          returnAmountCents: 10001,
        }),
      ).toThrow("Return amount (10001) exceeds available refundable amount (10000)");

      // При частичном возврате в прошлом
      expect(() =>
        calculatePosOrderRefund({
          orderTotalAmountCents: 10000,
          orderDiscountCents: 2000,
          orderPointsEarned: 240,
          returnAmountCents: 6000,
          previouslyRefundedAmountCents: 5000,
        }),
      ).toThrow("Return amount (6000) exceeds available refundable amount (5000)");
    });
  });
});

describe("calculateItemizedCashbackRevoke", () => {
  it("(а) возврат товара из группы-исключения не аннулирует кешбэк других товаров чека", () => {
    // Чек: товар А (кешбэк начислен), товар D-исключение (кешбэк = 0).
    // Глобальный ratio дал бы ненулевое аннулирование, итемизированный — 0.
    const itemBreakdown = [
      { sku: "A1", name: "Тонометр", quantity: 1, pointsEarned: 300 },
      { sku: "D1", name: "Уцененный костыль", quantity: 1, pointsEarned: 0 },
    ];

    const result = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "D1", name: "Уцененный костыль", quantity: 1 }],
      previouslyRevokedBySku: {},
    });

    expect(result).toEqual({
      itemized: true,
      cashbackToRevoke: 0,
      revokedBySku: { D1: 0 },
    });
  });

  it("(б) возврат 1 единицы из строки quantity=3, pointsEarned=300 аннулирует только 100", () => {
    const itemBreakdown = [{ sku: "B1", name: "Бандаж", quantity: 3, pointsEarned: 300 }];

    const result = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "B1", name: "Бандаж", quantity: 1 }],
      previouslyRevokedBySku: {},
    });

    expect(result).toEqual({
      itemized: true,
      cashbackToRevoke: 100,
      revokedBySku: { B1: 100 },
    });
  });

  it("(в) повторный частичный возврат той же строки не аннулирует больше, чем осталось", () => {
    const itemBreakdown = [{ sku: "B1", name: "Бандаж", quantity: 3, pointsEarned: 300 }];

    // Первая единица уже аннулирована (100), возвращаем ещё 2 единицы разом.
    const result = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "B1", name: "Бандаж", quantity: 2 }],
      previouslyRevokedBySku: { B1: 100 },
    });

    expect(result).toEqual({
      itemized: true,
      cashbackToRevoke: 200,
      revokedBySku: { B1: 300 },
    });

    // Третья попытка вернуть что-то по этой же строке — остатка уже нет.
    const result2 = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "B1", name: "Бандаж", quantity: 1 }],
      previouslyRevokedBySku: { B1: 300 },
    });
    expect(result2).toEqual({
      itemized: true,
      cashbackToRevoke: 0,
      revokedBySku: { B1: 300 },
    });
  });

  it("(в-доп) ключи previouslyRevokedBySku, не участвующие в возврате, сохраняются без изменений", () => {
    const itemBreakdown = [
      { sku: "A1", name: "Тонометр", quantity: 1, pointsEarned: 300 },
      { sku: "B1", name: "Бандаж", quantity: 1, pointsEarned: 100 },
    ];

    const result = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "A1", name: "Тонометр", quantity: 1 }],
      previouslyRevokedBySku: { B1: 50 },
    });

    expect(result).toEqual({
      itemized: true,
      cashbackToRevoke: 300,
      revokedBySku: { A1: 300, B1: 50 },
    });
  });

  it("(г) позиция без sku или sku не найден в чеке -> itemized: false", () => {
    const itemBreakdown = [{ sku: "A1", name: "Тонометр", quantity: 1, pointsEarned: 300 }];

    const noSku = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ name: "Без SKU", quantity: 1 }],
      previouslyRevokedBySku: {},
    });
    expect(noSku).toEqual({ itemized: false, cashbackToRevoke: 0, revokedBySku: {} });

    const unknownSku = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [{ sku: "ZZZ", name: "Неизвестный товар", quantity: 1 }],
      previouslyRevokedBySku: {},
    });
    expect(unknownSku).toEqual({ itemized: false, cashbackToRevoke: 0, revokedBySku: {} });

    // Смешанный случай: одна позиция известна, вторая без sku -> всё равно false.
    const mixed = calculateItemizedCashbackRevoke({
      itemBreakdown,
      returnedItems: [
        { sku: "A1", name: "Тонометр", quantity: 1 },
        { name: "Без SKU", quantity: 1 },
      ],
      previouslyRevokedBySku: {},
    });
    expect(mixed).toEqual({ itemized: false, cashbackToRevoke: 0, revokedBySku: {} });
  });

  it("(д) пустой returnedItems -> itemized: false", () => {
    const result = calculateItemizedCashbackRevoke({
      itemBreakdown: [{ sku: "A1", name: "Тонометр", quantity: 1, pointsEarned: 300 }],
      returnedItems: [],
      previouslyRevokedBySku: {},
    });
    expect(result).toEqual({ itemized: false, cashbackToRevoke: 0, revokedBySku: {} });
  });
});
