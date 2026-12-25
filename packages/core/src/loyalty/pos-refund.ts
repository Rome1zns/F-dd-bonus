export interface PosOrderRefundCalculationInput {
  /** Исходная сумма чека (T) */
  orderTotalAmountCents: number;
  /** Исходная скидка бонусами (D) */
  orderDiscountCents: number;
  /** Исходно начисленный кешбэк (E) */
  orderPointsEarned: number;
  /** Стоимость возвращаемых товаров (R) */
  returnAmountCents: number;
  /** Ранее возвращенная сумма по этому чеку (по умолчанию 0) */
  previouslyRefundedAmountCents?: number;
  /** Ранее восстановленные бонусы (по умолчанию 0) */
  previouslyRestoredPoints?: number;
  /** Ранее аннулированный кешбэк (по умолчанию 0) */
  previouslyRevokedPoints?: number;
}

export interface PosOrderRefundCalculationResult {
  /**
   * Сколько списанных бонусов вернуть покупателю.
   * Этап 24: ВСЕГДА 0 — списанные бонусы на возврате не восстанавливаются (см. JSDoc функции).
   */
  pointsToRestore: number;
  /** Сколько начисленного кешбэка аннулировать */
  cashbackToRevoke: number;
  /** Сколько денег вернуть покупателю */
  refundCashAmountCents: number;
  /** Стал ли чек полностью возвращенным */
  isFullRefund: boolean;
  /** Остаток невозвращенной суммы чека */
  remainingOrderAmountCents: number;
}

/**
 * Расчет пропорционального или полного возврата заказа по чеку POS.
 *
 * Правило Этапа 24 (новое бизнес-правило): списанные бонусы при возврате НЕ
 * восстанавливаются на баланс покупателя — это предотвращает схему "оплатил
 * бонусами → вернул → получил бонусы повторно". Денежная часть возврата
 * всё равно считается корректно (клиент получает деньгами ровно ту часть,
 * которую изначально заплатил деньгами, а не бонусами). Поэтому наружу
 * функция всегда возвращает pointsToRestore = 0, но внутренняя доля чека,
 * которая была оплачена бонусами (pointsPortionOfReturn), по-прежнему
 * вычисляется и вычитается из суммы денежного возврата.
 *
 * ВАЖНО: эта функция считает `cashbackToRevoke` ГЛОБАЛЬНО-ПРОПОРЦИОНАЛЬНО
 * (по отношению суммы возврата ко всей сумме чека), что корректно только
 * когда в запросе на возврат неизвестны конкретные позиции чека. Когда
 * вызывающий код (роутер POS) знает, какие именно товары возвращаются и их
 * SKU совпадают с данными из `order.metadata.itemBreakdown`, он должен
 * вместо этого использовать `calculateItemizedCashbackRevoke` — она
 * аннулирует кешбэк только за фактически возвращённые позиции (например,
 * возврат товара без кешбэка не должен аннулировать кешбэк за другие
 * товары того же чека). Если позиционный расчёт невозможен (нет SKU или
 * SKU не найден в чеке), используется этот (ratio) расчёт как fallback.
 *
 * Логика:
 * 1. Валидация: returnAmountCents > 0.
 * 2. Доступный остаток для возврата: availableToRefund = orderTotalAmountCents - previouslyRefundedAmountCents.
 * 3. Если returnAmountCents > availableToRefund -> ошибка.
 * 4. Если returnAmountCents === availableToRefund (полный возврат или возврат последнего остатка):
 *    - pointsPortionOfReturn = Math.max(0, orderDiscountCents - previouslyRestoredPoints)
 *    - cashbackToRevoke = Math.max(0, orderPointsEarned - previouslyRevokedPoints)
 *    - isFullRefund = true
 * 5. Если частичный возврат:
 *    - ratio = returnAmountCents / orderTotalAmountCents
 *    - pointsPortionOfReturn = Math.min(orderDiscountCents - previouslyRestoredPoints, Math.round(orderDiscountCents * ratio))
 *    - cashbackToRevoke = Math.min(orderPointsEarned - previouslyRevokedPoints, Math.round(orderPointsEarned * ratio))
 *    - isFullRefund = false
 * 6. refundCashAmountCents = Math.max(0, returnAmountCents - pointsPortionOfReturn)
 * 7. remainingOrderAmountCents = availableToRefund - returnAmountCents
 * 8. pointsToRestore (наружу) = 0 всегда (Этап 24).
 */
export function calculatePosOrderRefund(
  input: PosOrderRefundCalculationInput,
): PosOrderRefundCalculationResult {
  const {
    orderTotalAmountCents,
    orderDiscountCents,
    orderPointsEarned,
    returnAmountCents,
  } = input;

  const previouslyRefundedAmountCents = input.previouslyRefundedAmountCents ?? 0;
  const previouslyRestoredPoints = input.previouslyRestoredPoints ?? 0;
  const previouslyRevokedPoints = input.previouslyRevokedPoints ?? 0;

  if (returnAmountCents <= 0) {
    throw new Error("Return amount must be positive");
  }

  const availableToRefund = orderTotalAmountCents - previouslyRefundedAmountCents;
  if (returnAmountCents > availableToRefund) {
    throw new Error(
      `Return amount (${returnAmountCents}) exceeds available refundable amount (${availableToRefund})`,
    );
  }

  let pointsPortionOfReturn: number;
  let cashbackToRevoke: number;
  let isFullRefund: boolean;

  if (returnAmountCents === availableToRefund) {
    pointsPortionOfReturn = Math.max(0, orderDiscountCents - previouslyRestoredPoints);
    cashbackToRevoke = Math.max(0, orderPointsEarned - previouslyRevokedPoints);
    isFullRefund = true;
  } else {
    const ratio = returnAmountCents / orderTotalAmountCents;
    pointsPortionOfReturn = Math.max(
      0,
      Math.min(
        orderDiscountCents - previouslyRestoredPoints,
        Math.round(orderDiscountCents * ratio),
      ),
    );
    cashbackToRevoke = Math.max(
      0,
      Math.min(
        orderPointsEarned - previouslyRevokedPoints,
        Math.round(orderPointsEarned * ratio),
      ),
    );
    isFullRefund = false;
  }

  const refundCashAmountCents = Math.max(0, returnAmountCents - pointsPortionOfReturn);
  const remainingOrderAmountCents = availableToRefund - returnAmountCents;

  return {
    // Этап 24: списанные бонусы никогда не восстанавливаются на баланс покупателя.
    pointsToRestore: 0,
    cashbackToRevoke,
    refundCashAmountCents,
    isFullRefund,
    remainingOrderAmountCents,
  };
}

/** Строка исходного чека из `order.metadata.itemBreakdown`, нужная для позиционного аннулирования кешбэка. */
export interface RefundItemBreakdownEntry {
  sku: string | null;
  name: string;
  /** Исходное количество в чеке */
  quantity: number;
  /** Начислено бонусов именно за эту строку при коммите */
  pointsEarned: number;
}

/** Позиция, которую клиент возвращает (из запроса на возврат). */
export interface RefundRequestedItem {
  sku?: string;
  name: string;
  /** Сколько возвращается */
  quantity: number;
}

export interface ItemizedCashbackRevokeInput {
  /** order.metadata.itemBreakdown из исходного чека */
  itemBreakdown: RefundItemBreakdownEntry[];
  /** input.items из запроса на возврат */
  returnedItems: RefundRequestedItem[];
  /**
   * Сколько бонусов уже аннулировано по каждому SKU в предыдущих частичных
   * возвратах этого же чека. Ключ "" для строк без SKU.
   */
  previouslyRevokedBySku: Record<string, number>;
}

export interface ItemizedCashbackRevokeResult {
  /**
   * true, если ВСЕ возвращаемые позиции имеют sku и найдены в itemBreakdown —
   * тогда применён итемизированный расчёт. false — нужно использовать старый
   * ratio-расчёт (fallback), эта функция тогда ничего не считает
   * (revokedBySku пустой, cashbackToRevoke = 0).
   */
  itemized: boolean;
  /** Сколько бонусов аннулировать в сумме по всем возвращаемым позициям (только если itemized=true). */
  cashbackToRevoke: number;
  /**
   * Обновлённая карта "сколько всего аннулировано по SKU"
   * (previouslyRevokedBySku + аннулированное в этом возврате) — персистить
   * в order.metadata для следующих частичных возвратов. Только если itemized=true.
   */
  revokedBySku: Record<string, number>;
}

/**
 * Позиционный (итемизированный) расчёт аннулируемого кешбэка при частичном
 * возврате товара. В отличие от `calculatePosOrderRefund` (глобальный ratio),
 * аннулирует бонусы только за ту строку чека, которая реально возвращается —
 * например, возврат товара из группы-исключения (кешбэк за него не начислялся)
 * не должен аннулировать кешбэк за другие товары этого же чека.
 *
 * Логика:
 * 1. Если `returnedItems` пуст, или хотя бы у одной позиции нет sku, или
 *    хотя бы один sku не найден в `itemBreakdown` — возвращает
 *    `{ itemized: false, cashbackToRevoke: 0, revokedBySku: {} }` (вызывающий
 *    код должен использовать старый ratio-подход).
 * 2. Иначе строки `itemBreakdown` агрегируются по sku (на случай дублей —
 *    суммируются quantity и pointsEarned).
 * 3. Для каждой возвращаемой позиции: perUnitPoints = floor(pointsEarned /
 *    quantity) по агрегированной строке; аннулируется
 *    min(pointsEarned - previouslyRevoked, perUnitPoints * returnedQuantity),
 *    не меньше 0.
 * 4. Возвращает сумму аннулированного по всем позициям и обновлённую карту
 *    revokedBySku (со всеми исходными ключами, не только затронутыми).
 */
export function calculateItemizedCashbackRevoke(
  input: ItemizedCashbackRevokeInput,
): ItemizedCashbackRevokeResult {
  const { itemBreakdown, returnedItems, previouslyRevokedBySku } = input;

  if (returnedItems.length === 0) {
    return { itemized: false, cashbackToRevoke: 0, revokedBySku: {} };
  }

  // Любая возвращаемая позиция без SKU — позиционный расчёт невозможен.
  if (returnedItems.some((item) => !item.sku || item.sku.trim().length === 0)) {
    return { itemized: false, cashbackToRevoke: 0, revokedBySku: {} };
  }

  // Агрегируем строки исходного чека по sku (несколько строк с одним sku — редкий случай, складываем).
  const aggregatedBySku = new Map<string, { quantity: number; pointsEarned: number }>();
  for (const line of itemBreakdown) {
    if (!line.sku) continue;
    const existing = aggregatedBySku.get(line.sku);
    if (existing) {
      existing.quantity += line.quantity;
      existing.pointsEarned += line.pointsEarned;
    } else {
      aggregatedBySku.set(line.sku, { quantity: line.quantity, pointsEarned: line.pointsEarned });
    }
  }

  // Любой sku, не найденный в чеке, — позиционный расчёт невозможен.
  for (const item of returnedItems) {
    if (!aggregatedBySku.has(item.sku as string)) {
      return { itemized: false, cashbackToRevoke: 0, revokedBySku: {} };
    }
  }

  const revokedBySku: Record<string, number> = { ...previouslyRevokedBySku };
  let cashbackToRevoke = 0;

  for (const item of returnedItems) {
    const sku = item.sku as string;
    const line = aggregatedBySku.get(sku);
    if (!line) continue;
    const perUnitPoints = line.quantity > 0 ? Math.floor(line.pointsEarned / line.quantity) : 0;
    const alreadyRevoked = previouslyRevokedBySku[sku] ?? 0;
    const grossRevokeForThisReturn = Math.max(
      0,
      Math.min(line.pointsEarned - alreadyRevoked, perUnitPoints * item.quantity),
    );

    cashbackToRevoke += grossRevokeForThisReturn;
    revokedBySku[sku] = alreadyRevoked + grossRevokeForThisReturn;
  }

  return { itemized: true, cashbackToRevoke, revokedBySku };
}
