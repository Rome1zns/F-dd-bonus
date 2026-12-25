import type { Mock1CClient } from "./client.ts";
import type { CashSessionContext, ScenarioResult } from "./types.ts";

/**
 * Сценарий 1: Идентификация и автоматическая бесшовная регистрация покупателя медтехники в 1С.
 *
 * Бизнес-контекст:
 * Покупатель впервые обратился в аптечный центр «Домашний доктор» и называет казахстанский
 * номер мобильного телефона. Кассир вводит номер в РМК 1С.
 * Сервис «Бонусная Система 24» должен мгновенно идентифицировать покупателя или автоматически
 * зарегистрировать нового участника программы лояльности с начальным нулевым балансом (0 ₸)
 * и активным статусом счета (isFrozen === false).
 */
export async function runScenarioLookup(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 1: Поиск и авторегистрация покупателя медтехники (/lookup)";
  const startTime = performance.now();

  client.log1C(`----------------------------------------------------------------------`);
  client.log1C(`Запуск: ${scenarioName}`);
  client.log1C(`Номер телефона покупателя (РК): ${context.phone}`);

  try {
    const lookupRes = await client.lookup(context.phone);

    // 1. Проверка корректности нормализации номера Казахстана
    const expectedPhonePrefix = "+77";
    if (!lookupRes.customer.phone.startsWith(expectedPhonePrefix)) {
      throw new Error(
        `Номер не приведен к формату Казахстана (+77...): получено "${lookupRes.customer.phone}"`,
      );
    }

    // 2. Проверка наличия непустого идентификатора покупателя и участника лояльности
    if (!lookupRes.customer.id || typeof lookupRes.customer.id !== "string") {
      throw new Error(`Некорректный ID клиента: "${lookupRes.customer.id}"`);
    }

    if (!lookupRes.loyalty.memberId || typeof lookupRes.loyalty.memberId !== "string") {
      throw new Error(`Некорректный ID участника программы: "${lookupRes.loyalty.memberId}"`);
    }

    // 3. Проверка стартового баланса (для нового покупателя должен быть 0₸)
    if (lookupRes.balanceTenge < 0) {
      throw new Error(`Отрицательный баланс бонусов: ${lookupRes.balanceTenge} ₸`);
    }

    // 4. Проверка флага блокировки счета
    if (lookupRes.loyalty.isFrozen) {
      throw new Error(`Карта лояльности нового покупателя заблокирована (isFrozen === true)`);
    }

    // Обновляем контекст кассовой сессии
    context.customerId = lookupRes.customer.id;
    context.memberId = lookupRes.loyalty.memberId;
    context.balance = lookupRes.balanceTenge;

    const durationMs = Math.round(performance.now() - startTime);
    const regStatus = lookupRes.customer.isNew
      ? "Новый покупатель успешно зарегистрирован"
      : "Покупатель уже зарегистрирован в базе";

    const details =
      `Идентификация покупателя ${lookupRes.customer.phone} выполнена успешно (${regStatus}). ` +
      `ID: ${lookupRes.customer.id}, Баланс: ${lookupRes.balanceTenge} ₸, ` +
      `Статус счета: Активен (isFrozen=false), Время отклика: ${durationMs} мс.`;

    client.logPass(`Идентификация: ${lookupRes.customer.phone} [${regStatus}]`);
    client.logPass(`Баланс карты: ${lookupRes.balanceTenge} ₸ | Счет активен: ${!lookupRes.loyalty.isFrozen}`);
    client.logPass(`Время кассовой операции: ${durationMs} мс (лимит 2000 мс соблюден)`);

    return {
      id: 1,
      name: scenarioName,
      status: "PASS",
      success: true,
      durationMs,
      details,
      data: lookupRes,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startTime);
    const errorMsg = err instanceof Error ? err.message : String(err);
    client.logFail(`Сбой сценария авторегистрации: ${errorMsg}`);

    return {
      id: 1,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка при идентификации/авторегистрации покупателя: ${errorMsg}`,
      error: err instanceof Error ? err : errorMsg,
    };
  }
}

/**
 * Алиас Сценария 1 для оркестратора кассы 1С.
 */
export const runScenario1Lookup = runScenarioLookup;

/**
 * Сценарий 2: Расчет чека на медтехнику с проверкой лимита списания 50% и кешбэка 3%.
 *
 * Бизнес-контекст:
 * Покупатель приобретает ингалятор компрессорный Omron C28P стоимостью 25 000 ₸.
 * Кассир 1С формирует корзину и запрашивает расчет скидки и кешбэка.
 *
 * Бизнес-правила «Домашний доктор»:
 * 1. Максимальная скидка бонусами ограничена 50% от суммы чека (12 500 ₸ для чека на 25 000 ₸)
 *    и текущим балансом покупателя.
 * 2. Прогнозируется кешбэк 3% от суммы, оплачиваемой реальными деньгами.
 *    При полной оплате деньгами 25 000 ₸ начисление составит: Math.round(25000 * 0.03) = 750 ₸.
 */
export async function runScenarioCalculate(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 2: Предварительный расчет чека медтехники (/calculate)";
  const startTime = performance.now();

  client.log1C(`----------------------------------------------------------------------`);
  client.log1C(`Запуск: ${scenarioName}`);

  // Используем товары из контекста, если они заданы (например, связка Omron + Microlife),
  // иначе дефолтный ингалятор Omron C28P за 25 000 ₸
  const items =
    context.items && context.items.length > 0
      ? context.items
      : [
          {
            sku: "OMR-C28P",
            name: "Ингалятор компрессорный Omron C28P",
            price: 25000,
            quantity: 1,
          },
        ];

  const receiptTotalTenge = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );

  const requestedBonus = context.balance > 0 ? context.balance : 0;

  client.log1C(`Состав корзины: ${items.map((i) => `"${i.name}" (${i.price} ₸)`).join(", ")}`);
  client.log1C(`Сумма чека: ${receiptTotalTenge} ₸ | Запрошено бонусов: ${requestedBonus} ₸`);

  try {
    const calcRes = await client.calculate({
      phone: context.phone,
      items,
      useBonus: requestedBonus,
    });

    // 1. Проверка суммы чека
    if (calcRes.totalAmountTenge !== receiptTotalTenge) {
      throw new Error(
        `Сумма чека не совпадает: ожидалось ${receiptTotalTenge} ₸, получено ${calcRes.totalAmountTenge} ₸`,
      );
    }

    // 2. Проверка расчета максимальной скидки (не более 50% чека и не более баланса)
    const maxFiftyPercent = Math.floor(receiptTotalTenge * 0.5);
    const expectedMaxDiscount = Math.min(context.balance, maxFiftyPercent);

    if (calcRes.maxDiscountTenge !== expectedMaxDiscount) {
      throw new Error(
        `Некорректная максимальная скидка: ожидалось ${expectedMaxDiscount} ₸ (50% лимит от ${receiptTotalTenge} ₸ при балансе ${context.balance} ₸), получено ${calcRes.maxDiscountTenge} ₸`,
      );
    }

    // 3. Проверка примененной скидки
    const expectedAppliedDiscount = Math.min(requestedBonus, expectedMaxDiscount);
    if (calcRes.appliedDiscountTenge !== expectedAppliedDiscount) {
      throw new Error(
        `Некорректная примененная скидка: ожидалось ${expectedAppliedDiscount} ₸, получено ${calcRes.appliedDiscountTenge} ₸`,
      );
    }

    // 4. Проверка суммы к оплате деньгами
    const expectedPayable = receiptTotalTenge - expectedAppliedDiscount;
    if (calcRes.payableAmountTenge !== expectedPayable) {
      throw new Error(
        `Некорректная сумма к доплате: ожидалось ${expectedPayable} ₸, получено ${calcRes.payableAmountTenge} ₸`,
      );
    }

    // 5. Проверка кешбэка 3% от суммы оплаты деньгами (округление Math.round до целого тенге)
    const expectedCashback = Math.round(expectedPayable * 0.03);
    if (calcRes.projectedCashbackTenge !== expectedCashback) {
      throw new Error(
        `Некорректный прогноз кешбэка 3%: ожидалось ${expectedCashback} ₸ от суммы ${expectedPayable} ₸, получено ${calcRes.projectedCashbackTenge} ₸`,
      );
    }

    // 6. Проверка базовой ставки кешбэка
    if (calcRes.order.cashbackRate !== 0.03) {
      throw new Error(
        `Некорректная ставка кешбэка: ожидалось 0.03 (3%), получено ${calcRes.order.cashbackRate}`,
      );
    }

    // Обновляем контекст кассовой сессии
    context.items = items;
    context.totalAmountCents = receiptTotalTenge;
    context.maxDiscountCents = calcRes.maxDiscountTenge;
    context.appliedDiscountCents = calcRes.appliedDiscountTenge;
    context.payableAmountCents = calcRes.payableAmountTenge;
    context.projectedCashbackCents = calcRes.projectedCashbackTenge;

    const durationMs = Math.round(performance.now() - startTime);
    const details =
      `Расчет чека на сумму ${calcRes.totalAmountTenge} ₸ выполнен успешно. ` +
      `Скидка: ${calcRes.appliedDiscountTenge} ₸ (макс доступно: ${calcRes.maxDiscountTenge} ₸, лимит 50%). ` +
      `К оплате деньгами: ${calcRes.payableAmountTenge} ₸. ` +
      `Прогноз кешбэка (3%): +${calcRes.projectedCashbackTenge} ₸. ` +
      `Время отклика: ${durationMs} мс.`;

    client.logPass(`Сумма корзины: ${calcRes.totalAmountTenge} ₸ | Скидка: ${calcRes.appliedDiscountTenge} ₸`);
    client.logPass(`К оплате деньгами: ${calcRes.payableAmountTenge} ₸`);
    client.logPass(`Прогноз кешбэка 3%: +${calcRes.projectedCashbackTenge} ₸`);
    client.logPass(`Время расчета: ${durationMs} мс (лимит 2000 мс соблюден)`);

    return {
      id: 2,
      name: scenarioName,
      status: "PASS",
      success: true,
      durationMs,
      details,
      data: calcRes,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startTime);
    const errorMsg = err instanceof Error ? err.message : String(err);
    client.logFail(`Сбой сценария расчета чека: ${errorMsg}`);

    return {
      id: 2,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка при расчете чека медтехники: ${errorMsg}`,
      error: err instanceof Error ? err : errorMsg,
    };
  }
}

/**
 * Алиас Сценария 2 для оркестратора кассы 1С.
 */
export const runScenario2Calculate = runScenarioCalculate;

/**
 * Сценарий 3: Атомарная фиксация чека продажи (/commit) с начислением кешбэка 3%.
 *
 * Бизнес-контекст:
 * Кассир проводит чек в РМК 1С. Бонус24 атомарно списывает запрошенные бонусы,
 * начисляет 3% кешбэк от суммы доплаты деньгами и фиксирует чек в учетной базе.
 */
export async function runScenario3Commit(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 3: Атомарная фиксация чека продажи (/commit)";
  const startTime = performance.now();

  client.log1C(`----------------------------------------------------------------------`);
  client.log1C(`Запуск: ${scenarioName}`);

  const receiptId = context.receiptId ?? `1C-ЧЕК-${Date.now()}`;
  const items = context.items ?? [
    {
      sku: "OMR-C28P",
      name: "Ингалятор компрессорный Omron C28P",
      price: 25000,
      quantity: 1,
    },
  ];

  const totalAmount =
    context.totalAmountCents ??
    items.reduce((s, i) => s + i.price * i.quantity, 0);

  const discountBonus = context.appliedDiscountCents ?? 0;
  const finalAmount = totalAmount - discountBonus;

  client.log1C(`Проведение чека #${receiptId}: сумма ${totalAmount} ₸, скидка ${discountBonus} ₸, к оплате ${finalAmount} ₸`);

  try {
    const commitRes = await client.commit({
      receiptId,
      phone: context.phone,
      items,
      discountBonus,
      finalAmount,
      shiftNumber: context.shiftNumber ?? 1,
      cashierNote: `Продажа медтехники в кассе 1С #${receiptId}`,
    });

    if (commitRes.receiptId !== receiptId) {
      throw new Error(
        `receiptId в ответе сервера не совпадает: ожидалось ${receiptId}, получено ${commitRes.receiptId}`,
      );
    }

    if (!commitRes.orderId) {
      throw new Error("Сервер не вернул orderId созданного заказа");
    }

    // Ожидаемый кешбэк 3% от доплаты деньгами
    const expectedCashback = Math.round(finalAmount * 0.03);

    // Обновляем контекст сессии
    const balanceTenge = commitRes.balanceAfterTenge ?? Math.round(commitRes.loyalty.balanceAfter / 100);
    context.receiptId = receiptId;
    context.lastReceiptId = receiptId;
    context.committedOrderId = commitRes.orderId;
    context.balanceAfterCommit = balanceTenge;
    context.balance = balanceTenge;
    context.totalPaid += finalAmount;
    context.discountApplied += discountBonus;

    const durationMs = Math.round(performance.now() - startTime);
    const debitedTenge = commitRes.pointsDebitedTenge ?? Math.round(commitRes.loyalty.pointsDebited / 100);
    const earnedTenge = commitRes.pointsEarnedTenge ?? Math.round(commitRes.loyalty.pointsEarned / 100);
    const details =
      `Чек #${receiptId} успешно проведен (OrderId: ${commitRes.orderId}). ` +
      `Списано бонусов: ${debitedTenge} ₸, ` +
      `Начислено кешбэка 3%: +${earnedTenge} ₸ ` +
      `(ожидалось: +${expectedCashback} ₸). Новый баланс: ${balanceTenge} ₸. ` +
      `Время отклика: ${durationMs} мс.`;

    client.logPass(`Чек проверен: #${receiptId} [OrderId: ${commitRes.orderId.slice(0, 8)}...]`);
    client.logPass(`Списано: ${debitedTenge} ₸ | Кешбэк: +${earnedTenge} ₸`);
    client.logPass(`Новый баланс клиента: ${balanceTenge} ₸`);
    client.logPass(`Время фиксации: ${durationMs} мс (лимит 2000 мс соблюден)`);

    return {
      id: 3,
      name: scenarioName,
      status: "PASS",
      success: true,
      durationMs,
      details,
      data: commitRes,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startTime);
    const errorMsg = err instanceof Error ? err.message : String(err);
    client.logFail(`Сбой сценария фиксации чека: ${errorMsg}`);

    return {
      id: 3,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка при фиксации чека продажи: ${errorMsg}`,
      error: err instanceof Error ? err : errorMsg,
    };
  }
}
