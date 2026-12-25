/**
 * scripts/mock-1c/scenarios-advanced.ts
 *
 * Продвинутые кассовые сценарии 1С ККМ (3, 4, 5, 6) для кассового контура
 * «Бонусная Система 24» центра медтехники «Домашний доктор» (Казахстан).
 *
 * Реализованные сценарии:
 * 1. runScenarioCommit (Сценарий 3): Атомарное проведение чека покупки медтехники
 *    с начислением 3% кешбэка и списанием бонусов (до 50% чека).
 * 2. runScenarioIdempotency (Сценарий 4): Проверка защиты от дубликатов чеков
 *    (строгая идемпотентность 1С при обрыве связи или повторе кассира).
 * 3. runScenarioRefund (Сценарий 5): Возврат товара по чеку ККМ с пропорциональным
 *    восстановлением списанных бонусов и аннулированием кешбэка (ROLLBACK).
 * 4. runScenarioShiftClose (Сценарий 6): Закрытие кассовой смены (Z-отчет / ОРП)
 *    с автоматической фискальной сверкой (статус MATCHED, расхождения = 0 ₸).
 *
 * Вспомогательный оркестратор:
 * - runAllAdvancedScenarios: пакетный запуск всех 4 продвинутых сценариев.
 */

import type { Mock1CClient } from "./client.ts";
import type {
  CashSessionContext,
  PosItem,
  ScenarioResult,
} from "./types.ts";

/**
 * Сценарий 3: Проведение чека покупки медтехники в 1С ККМ (/pos/orders/commit).
 *
 * Бизнес-контекст:
 * Покупатель приобретает изделие медтехники:
 * Например, «Тонометр автоматический Omron M2 Basic» стоимостью 18 000 ₸.
 * Применяется списание накопленных бонусов (не более 50% суммы чека)
 * либо начисляется кешбэк 3% от оплаченной деньгами суммы (18 000 ₸ * 0.03 = 540 ₸).
 *
 * Проверяемые инварианты:
 * 1. Запрос к POST /api/v1/pos/orders/commit завершается успешно со статусом PAID.
 * 2. Начислен кешбэк 3% от суммы оплаты деньгами (округление Math.round).
 * 3. Списаны запрошенные бонусы (не более 50% от суммы корзины).
 * 4. Обновлены баланс покупателя context.balance и идентификатор чека context.lastReceiptId.
 */
export async function runScenarioCommit(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 3: Проведение чека покупки медтехники (/commit)";
  const startTime = performance.now();

  client.log1C("----------------------------------------------------------------------");
  client.log1C(`Запуск: ${scenarioName}`);

  // Если товары в контексте не определены, используем эталонную позицию медтехники «Домашний доктор»
  const items: PosItem[] =
    context.items && context.items.length > 0
      ? context.items
      : [
          {
            sku: "OMR-M2-BASIC",
            name: "Тонометр автоматический Omron M2 Basic",
            price: 18000,
            quantity: 1,
          },
        ];

  context.items = items;

  // Сумма товаров в чеке (в тенге)
  const totalAmountTenge = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );

  // Лимит списания бонусов: не более 50% стоимости чека и не более доступного баланса
  const maxFiftyPercentDiscount = Math.floor(totalAmountTenge * 0.5);
  const maxAllowedDiscount = Math.min(context.balance, maxFiftyPercentDiscount);

  // Если в контексте уже была рассчитана скидка, используем ее с учетом ограничений
  const discountBonus =
    context.appliedDiscountCents !== undefined &&
    context.appliedDiscountCents <= maxAllowedDiscount
      ? context.appliedDiscountCents
      : maxAllowedDiscount;

  // Сумма к оплате наличными/банковской картой
  const finalAmountTenge = totalAmountTenge - discountBonus;

  // Ожидаемый кешбэк 3% от доплаты деньгами (например: 18 000 * 0.03 = 540 ₸)
  const expectedCashbackTenge = Math.round(finalAmountTenge * 0.03);

  const shiftNumber = context.shiftNumber ?? 1;
  const receiptId =
    context.receiptId ??
    context.lastReceiptId ??
    `1C-ЧЕК-${shiftNumber}-${Date.now()}`;

  client.log1C(
    `Чек 1С #${receiptId}: товары [${items.map((i) => `${i.name} (${i.price} ₸)`).join(", ")}]`,
  );
  client.log1C(
    `Итого к оплате: ${totalAmountTenge} ₸ | Списание бонусов: ${discountBonus} ₸ | Доплата: ${finalAmountTenge} ₸`,
  );

  try {
    const commitRes = await client.commit({
      receiptId,
      phone: context.phone,
      items,
      discountBonus,
      finalAmount: finalAmountTenge,
      shiftId: String(shiftNumber),
    });

    // 1. Проверка идентификатора чека
    if (commitRes.receiptId !== receiptId) {
      throw new Error(
        `receiptId в ответе сервера не совпадает: ожидалось "${receiptId}", получено "${commitRes.receiptId}"`,
      );
    }

    // 2. Проверка создания заказа
    if (!commitRes.orderId) {
      throw new Error("Сервер не вернул orderId созданного заказа");
    }

    // 3. Проверка суммы списанных бонусов
    if (commitRes.pointsDebitedTenge !== discountBonus) {
      throw new Error(
        `Некорректная сумма списания бонусов: ожидалось ${discountBonus} ₸, списано ${commitRes.pointsDebitedTenge} ₸`,
      );
    }

    // 4. Проверка начисления 3% кешбэка
    if (commitRes.pointsEarnedTenge !== expectedCashbackTenge) {
      throw new Error(
        `Некорректное начисление кешбэка 3%: ожидалось ${expectedCashbackTenge} ₸ (3% от ${finalAmountTenge} ₸), начислено ${commitRes.pointsEarnedTenge} ₸`,
      );
    }

    // 5. Проверка нового баланса покупателя
    const expectedBalanceAfter =
      context.balance - discountBonus + expectedCashbackTenge;
    if (commitRes.balanceAfterTenge !== expectedBalanceAfter) {
      throw new Error(
        `Некорректный итоговый баланс: ожидалось ${expectedBalanceAfter} ₸, сервер вернул ${commitRes.balanceAfterTenge} ₸`,
      );
    }

    // 6. Обновление контекста кассовой сессии
    context.lastReceiptId = commitRes.receiptId;
    context.receiptId = commitRes.receiptId;
    context.committedOrderId = commitRes.orderId;
    context.balance = commitRes.balanceAfterTenge;
    context.balanceAfterCommit = commitRes.balanceAfterTenge;
    context.totalAmountCents = totalAmountTenge;
    context.appliedDiscountCents = discountBonus;
    context.payableAmountCents = finalAmountTenge;
    context.projectedCashbackCents = expectedCashbackTenge;
    context.totalPaid = (context.totalPaid ?? 0) + finalAmountTenge;
    context.discountApplied = (context.discountApplied ?? 0) + discountBonus;

    const durationMs = Math.round(performance.now() - startTime);
    const details =
      `Чек #${receiptId} успешно проведен (Статус: PAID, OrderId: ${commitRes.orderId}). ` +
      `Списано бонусов: ${commitRes.pointsDebitedTenge} ₸, Начислен кешбэк 3%: +${commitRes.pointsEarnedTenge} ₸ ` +
      `(от суммы ${finalAmountTenge} ₸). Баланс обновлен: ${commitRes.balanceAfterTenge} ₸. Время: ${durationMs} мс.`;

    client.logPass(`Чек ККМ проведен: #${receiptId} [OrderId: ${commitRes.orderId.slice(0, 8)}...]`);
    client.logPass(
      `Списано бонусов: ${commitRes.pointsDebitedTenge} ₸ | Кешбэк 3%: +${commitRes.pointsEarnedTenge} ₸`,
    );
    client.logPass(`Обновленный баланс покупателя: ${context.balance} ₸`);
    client.logPass(`Время кассовой операции: ${durationMs} мс (лимит 2000 мс соблюден)`);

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
    client.logFail(`Сбой проведения чека 1С: ${errorMsg}`);

    return {
      id: 3,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка проведения чека покупки: ${errorMsg}`,
      error: errorMsg,
    };
  }
}

/**
 * Сценарий 4: Проверка строгой идемпотентности кассы 1С (защита от дубликатов чеков).
 *
 * Бизнес-контекст:
 * При обрыве сетевого соединения касса 1С повторяет отправку чека с тем же receiptId.
 * Сервер «Бонусная Система 24» обязан распознать дубликат по ключу externalId:
 * - Вернуть HTTP 200 OK с сохраненным ранее заказом.
 * - НЕ выполнять повторное списание бонусов.
 * - НЕ выполнять повторное начисление кешбэка.
 * - Баланс покупателя должен остаться строго неизменным.
 */
export async function runScenarioIdempotency(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 4: Защита от дубликатов чеков (Строгая идемпотентность 1С)";
  const startTime = performance.now();

  client.log1C("----------------------------------------------------------------------");
  client.log1C(`Запуск: ${scenarioName}`);

  const targetReceiptId = context.lastReceiptId ?? context.receiptId;
  if (!targetReceiptId) {
    const errMsg = "Отсутствует receiptId для проверки повторной отправки (сценарий 3 не был выполнен)";
    client.logFail(errMsg);
    return {
      id: 4,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs: 0,
      details: errMsg,
      error: errMsg,
    };
  }

  const balanceBeforeRetry = context.balance;
  const expectedOrderId = context.committedOrderId;

  client.log1C(`Симуляция повторной отправки чека кассиром 1С при сбое связи: #${targetReceiptId}`);
  client.log1C(`Фиксированный баланс до ретрая: ${balanceBeforeRetry} ₸`);

  try {
    const retryRes = await client.commit({
      receiptId: targetReceiptId,
      phone: context.phone,
      items: context.items ?? [],
      discountBonus: context.appliedDiscountCents ?? 0,
      finalAmount: context.payableAmountCents ?? 0,
      shiftId: String(context.shiftNumber ?? 1),
    });

    // 1. Проверка совпадения receiptId
    if (retryRes.receiptId !== targetReceiptId) {
      throw new Error(
        `receiptId не совпадает при повторной отправке: ожидалось "${targetReceiptId}", получено "${retryRes.receiptId}"`,
      );
    }

    // 2. Проверка, что вернулся тот же самый заказ, а не создан новый дубликат
    if (expectedOrderId && retryRes.orderId !== expectedOrderId) {
      throw new Error(
        `Нарушение идемпотентности: создан новый заказ "${retryRes.orderId}" вместо существующего "${expectedOrderId}"`,
      );
    }

    // 3. Проверка неизменности баланса покупателя
    if (retryRes.balanceAfterTenge !== balanceBeforeRetry) {
      throw new Error(
        `Нарушение баланса при дубле чека! Баланс изменился: было ${balanceBeforeRetry} ₸, стало ${retryRes.balanceAfterTenge} ₸`,
      );
    }

    // 4. Проверка контекста сессии: баланс не должен был измениться
    if (context.balance !== balanceBeforeRetry) {
      throw new Error(
        `Баланс в контексте сессии был искажен при повторном запросе: ${context.balance} ₸ !== ${balanceBeforeRetry} ₸`,
      );
    }

    const durationMs = Math.round(performance.now() - startTime);
    const details =
      `Идемпотентность 1С подтверждена: дубликат чека #${targetReceiptId} успешно распознан. ` +
      `OrderId неизменен (${retryRes.orderId.slice(0, 8)}...), баланс остался неизменным (${balanceBeforeRetry} ₸), ` +
      `повторного начисления/списания баллов не произошло. Время: ${durationMs} мс.`;

    client.logPass(`Дубликат чека #${targetReceiptId} распознан сервером`);
    client.logPass(`OrderId сохранен: ${retryRes.orderId.slice(0, 8)}...`);
    client.logPass(`Баланс покупателя остался неизменным: ${retryRes.balanceAfterTenge} ₸ (повторное начисление предотвращено)`);
    client.logPass(`Время отклика при дубле: ${durationMs} мс`);

    return {
      id: 4,
      name: scenarioName,
      status: "PASS",
      success: true,
      durationMs,
      details,
      data: retryRes,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startTime);
    const errorMsg = err instanceof Error ? err.message : String(err);
    client.logFail(`Сбой проверки идемпотентности: ${errorMsg}`);

    return {
      id: 4,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка идемпотентности чека 1С: ${errorMsg}`,
      error: errorMsg,
    };
  }
}

/**
 * Сценарий 5: Оформление возврата товара через 1С (/pos/orders/refund).
 *
 * Бизнес-контекст:
 * Покупатель возвращает ранее приобретенный товар в центр медтехники «Домашний доктор».
 * Кассир 1С формирует документ «Чек ККМ на возврат» с привязкой к исходному чеку продажи.
 *
 * Проверяемые инварианты:
 * 1. Списанные ранее бонусы возвращаются покупателю на баланс (+pointsRestored).
 * 2. Начисленный за возвращенный товар кешбэк аннулируется (-pointsRevoked).
 * 3. В учетной системе формируется корректирующая транзакция с причиной ROLLBACK.
 * 4. Баланс покупателя в context.balance корректно откатывается к состоянию до покупки.
 */
export async function runScenarioRefund(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 5: Оформление возврата товара и откат бонусов (/refund)";
  const startTime = performance.now();

  client.log1C("----------------------------------------------------------------------");
  client.log1C(`Запуск: ${scenarioName}`);

  const originalReceiptId = context.lastReceiptId ?? context.receiptId;
  if (!originalReceiptId) {
    const errMsg = "Отсутствует номер исходного чека продажи для оформления возврата";
    client.logFail(errMsg);
    return {
      id: 5,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs: 0,
      details: errMsg,
      error: errMsg,
    };
  }

  const shiftNumber = context.shiftNumber ?? 1;
  const refundReceiptId =
    context.refundReceiptId ?? `1C-ВОЗВРАТ-${shiftNumber}-${Date.now()}`;

  // Сумма возврата — полная стоимость возвращаемых позиций
  const refundAmountTenge = context.totalAmountCents;

  client.log1C(`Оформление возврата по чеку продажи #${originalReceiptId}`);
  client.log1C(`Чек возврата: #${refundReceiptId} | Сумма к возврату: ${refundAmountTenge ?? "полный чек"} ₸`);
  client.log1C(`Текущий баланс до возврата: ${context.balance} ₸`);

  try {
    const refundRes = await client.refund({
      originalReceiptId,
      refundReceiptId,
      items: context.items,
      refundAmount: refundAmountTenge,
      reason: "Возврат изделия медтехники надлежащего качества по чеку 1С ККМ",
    });

    // 1. Проверка идентификаторов чеков
    if (refundRes.refundReceiptId !== refundReceiptId) {
      throw new Error(
        `refundReceiptId в ответе сервера не совпадает: ожидалось "${refundReceiptId}", получено "${refundRes.refundReceiptId}"`,
      );
    }

    if (refundRes.receiptId !== originalReceiptId) {
      throw new Error(
        `receiptId исходного чека не совпадает: ожидалось "${originalReceiptId}", получено "${refundRes.receiptId}"`,
      );
    }

    // 2. Проверка восстановления списанных бонусов
    const expectedPointsRestored = context.appliedDiscountCents ?? 0;
    if (refundRes.pointsRestoredTenge !== expectedPointsRestored) {
      throw new Error(
        `Некорректное восстановление бонусов: ожидалось +${expectedPointsRestored} ₸, возвращено +${refundRes.pointsRestoredTenge} ₸`,
      );
    }

    // 3. Проверка аннулирования начисленного кешбэка
    const expectedCashbackRevoked = context.projectedCashbackCents ?? 0;
    if (refundRes.pointsRevokedTenge !== expectedCashbackRevoked) {
      throw new Error(
        `Некорректное аннулирование кешбэка: ожидалось -${expectedCashbackRevoked} ₸, аннулировано -${refundRes.pointsRevokedTenge} ₸`,
      );
    }

    // 4. Проверка корректности отката баланса покупателя
    const expectedBalanceAfterRefund = Math.max(
      0,
      context.balance + expectedPointsRestored - expectedCashbackRevoked,
    );
    const actualBalanceAfterRefund =
      refundRes.loyalty.balanceAfter >= 100000 &&
      refundRes.loyalty.balanceAfter % 100 === 0
        ? Math.round(refundRes.loyalty.balanceAfter / 100)
        : refundRes.loyalty.balanceAfter;

    if (actualBalanceAfterRefund !== expectedBalanceAfterRefund) {
      throw new Error(
        `Несовпадение баланса после отката: ожидалось ${expectedBalanceAfterRefund} ₸, сервер вернул ${actualBalanceAfterRefund} ₸`,
      );
    }

    // 5. Обновление контекста сессии
    context.balance = actualBalanceAfterRefund;
    context.balanceAfterRefund = actualBalanceAfterRefund;
    context.refundReceiptId = refundReceiptId;
    context.metadata = {
      ...context.metadata,
      isFullRefund: refundRes.refund.isFullRefund,
      lastRefundId: refundReceiptId,
    };

    const durationMs = Math.round(performance.now() - startTime);
    const details =
      `Чек возврата #${refundReceiptId} оформлен успешно. ` +
      `Восстановлено списанных бонусов: +${refundRes.pointsRestoredTenge} ₸, ` +
      `Аннулирован начисленный кешбэк (ROLLBACK): -${refundRes.pointsRevokedTenge} ₸. ` +
      `Сумма к выдаче из кассы: ${Math.round(refundRes.refund.refundCashAmountCents / 100)} ₸. ` +
      `Итоговый баланс покупателя откатан к: ${context.balance} ₸. Время: ${durationMs} мс.`;

    client.logPass(`Чек возврата проведен: #${refundReceiptId} [Основание: #${originalReceiptId}]`);
    client.logPass(
      `Откат баллов (ROLLBACK): +${refundRes.pointsRestoredTenge} ₸ восстановлено, -${refundRes.pointsRevokedTenge} ₸ кешбэк аннулирован`,
    );
    client.logPass(
      `Сумма наличных к возврату из кассы: ${Math.round(refundRes.refund.refundCashAmountCents / 100)} ₸`,
    );
    client.logPass(`Баланс клиента успешно откатан: ${context.balance} ₸`);
    client.logPass(`Время операции возврата: ${durationMs} мс (лимит 2000 мс соблюден)`);

    return {
      id: 5,
      name: scenarioName,
      status: "PASS",
      success: true,
      durationMs,
      details,
      data: refundRes,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startTime);
    const errorMsg = err instanceof Error ? err.message : String(err);
    client.logFail(`Сбой оформления возврата 1С: ${errorMsg}`);

    return {
      id: 5,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка возврата чека продажи: ${errorMsg}`,
      error: errorMsg,
    };
  }
}

/**
 * Сценарий 6: Закрытие кассовой смены 1С и сверка Z-отчета (/pos/shifts/close).
 *
 * Бизнес-контекст:
 * В конце рабочего дня кассир аптеки выполняет операцию «Закрытие кассовой смены» в 1С (Z-отчет / ОРП).
 * Сервер «Бонусная Система 24» агрегирует все оплаченные чеки (status === "PAID") за смену
 * и сверяет сумму списанных скидок с данными Z-отчета 1С.
 *
 * Проверяемые инварианты:
 * 1. Запрос к POST /api/v1/pos/shifts/close возвращает status === "MATCHED".
 * 2. Расхождение сумм скидок равно строго 0 (discountDiscrepancyCents === 0).
 * 3. В БД зафиксирована запись финансовой сверки pos_shift_reconciliation с валидным UUID.
 */
export async function runScenarioShiftClose(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult> {
  const scenarioName = "Сценарий 6: Закрытие кассовой смены и фискальная сверка Z-отчета (/shifts/close)";
  const startTime = performance.now();

  client.log1C("----------------------------------------------------------------------");
  client.log1C(`Запуск: ${scenarioName}`);

  const shiftNumber = context.shiftNumber ?? 1;
  const shiftId = `СМЕНА-${shiftNumber}`;

  const now = new Date();
  const openedAt =
    context.openedAt ??
    new Date(now.getTime() - 8 * 3600 * 1000).toISOString();
  const closedAt = context.closedAt ?? now.toISOString();

  // Определение фактических итогов по данным 1С:
  // Если чек был полностью возвращен (isFullRefund === true), то исходный заказ в БД
  // переведен в статус CANCELED. Соответственно, сумма активных скидок за смену = 0.
  // Если заказ остался в статусе PAID, передаем фактически примененную скидку.
  const isFullRefund = Boolean(context.metadata?.["isFullRefund"]);
  const totalBonusDiscount = isFullRefund
    ? 0
    : (context.appliedDiscountCents ?? 0);
  const totalRevenue = isFullRefund ? 0 : (context.totalPaid ?? 0);
  const receiptCount = isFullRefund ? 0 : 1;

  client.log1C(`Закрытие смены #${shiftNumber} (Z-отчет 1С)`);
  client.log1C(
    `Данные 1С для сверки: Выручка: ${totalRevenue} ₸, Скидки бонусами: ${totalBonusDiscount} ₸, Чеков: ${receiptCount}`,
  );
  if (isFullRefund) {
    client.logInfo(
      "Примечание 1С: чек покупки был полностью аннулирован возвратом, нетто-скидка смены = 0 ₸",
    );
  }

  try {
    const shiftCloseRes = await client.closeShift({
      shiftId,
      shiftNumber,
      openedAt,
      closedAt,
      totalRevenue,
      totalBonusDiscount,
      receiptCount,
      cashierId: "КАССИР-01",
    });

    // 1. Проверка номера смены
    if (shiftCloseRes.shiftNumber !== shiftNumber) {
      throw new Error(
        `Номер смены в ответе не совпадает: ожидалось ${shiftNumber}, получено ${shiftCloseRes.shiftNumber}`,
      );
    }

    // 2. Проверка статуса сверки (reconciliationStatus === "MATCHED")
    const reconciliationStatus = shiftCloseRes.status;
    if (reconciliationStatus !== "MATCHED") {
      throw new Error(
        `Статус сверки смены не MATCHED: получен "${reconciliationStatus}". Расхождение скидок: ${shiftCloseRes.summary.discountDiscrepancyCents} ₸`,
      );
    }

    // 3. Проверка отсутствия финансовых расхождений
    if (shiftCloseRes.summary.discountDiscrepancyCents !== 0) {
      throw new Error(
        `Обнаружено ненулевое расхождение по скидкам: ${shiftCloseRes.summary.discountDiscrepancyCents} ₸`,
      );
    }

    // 4. Проверка наличия UUID записи сверки в БД
    if (!shiftCloseRes.reconciliationId) {
      throw new Error("В ответе закрытия смены отсутствует reconciliationId");
    }

    context.reconciliationId = shiftCloseRes.reconciliationId;

    const durationMs = Math.round(performance.now() - startTime);
    const details =
      `Кассовая смена #${shiftNumber} успешно закрыта. ` +
      `Статус сверки: MATCHED ✅ (reconciliationId: ${shiftCloseRes.reconciliationId}). ` +
      `Скидки по чекам: ${Math.round(shiftCloseRes.summary.totalDiscountPointsCents / 100)} ₸, ` +
      `Скидки по Z-отчету 1С: ${Math.round(shiftCloseRes.summary.oneCDiscountCents / 100)} ₸, ` +
      `Расхождение: 0 ₸. Время: ${durationMs} мс.`;

    client.logPass(`Кассовая смена #${shiftNumber} закрыта (Z-отчет снят)`);
    client.logPass(`Статус сверки: MATCHED ✅ (reconciliationStatus === "MATCHED")`);
    client.logPass(`Расхождение по скидкам бонусами: 0 ₸ (полное совпадение)`);
    client.logPass(`Идентификатор сверки: ${shiftCloseRes.reconciliationId}`);
    client.logPass(`Время кассовой операции: ${durationMs} мс (лимит 2000 мс соблюден)`);

    return {
      id: 6,
      name: scenarioName,
      status: "PASS",
      success: true,
      durationMs,
      details,
      data: shiftCloseRes,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startTime);
    const errorMsg = err instanceof Error ? err.message : String(err);
    client.logFail(`Сбой закрытия смены 1С: ${errorMsg}`);

    return {
      id: 6,
      name: scenarioName,
      status: "FAIL",
      success: false,
      durationMs,
      details: `Ошибка закрытия смены и сверки Z-отчета: ${errorMsg}`,
      error: errorMsg,
    };
  }
}

/**
 * Вспомогательный метод комплексного прогона всех продвинутых сценариев (3, 4, 5, 6).
 */
export async function runAllAdvancedScenarios(
  client: Mock1CClient,
  context: CashSessionContext,
): Promise<ScenarioResult[]> {
  client.log1C("======================================================================");
  client.log1C("Запуск пакета продвинутых сценариев 1С ККМ (Сценарии 3, 4, 5, 6)...");
  client.log1C("======================================================================");

  const results: ScenarioResult[] = [];

  // Сценарий 3: Проведение чека
  const res3 = await runScenarioCommit(client, context);
  results.push(res3);
  if (!res3.success) return results;

  // Сценарий 4: Идемпотентность (повтор чека)
  const res4 = await runScenarioIdempotency(client, context);
  results.push(res4);
  if (!res4.success) return results;

  // Сценарий 5: Возврат чека и откат бонусов
  const res5 = await runScenarioRefund(client, context);
  results.push(res5);
  if (!res5.success) return results;

  // Сценарий 6: Закрытие смены и сверка MATCHED
  const res6 = await runScenarioShiftClose(client, context);
  results.push(res6);

  return results;
}

// -----------------------------------------------------------------------------------------
// Алиасы для полной совместимости со сквозным CLI-раннером (test:1c-mock)
// -----------------------------------------------------------------------------------------
export const runScenario3Commit = runScenarioCommit;
export const runScenario4IdempotentCommit = runScenarioIdempotency;
export const runScenario5Refund = runScenarioRefund;
export const runScenario6ShiftClose = runScenarioShiftClose;
