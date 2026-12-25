/**
 * Шаблоны сообщений WhatsApp для центра медицинской техники, ортопедии
 * и реабилитации «Домашний доктор» («Бонусная Система 24»).
 */

/**
 * Входные данные для формирования чека покупки с начислением и списанием бонусов.
 */
export interface ReceiptMessageData {
  /**
   * Имя клиента (опционально, для персонального обращения).
   */
  customerName?: string;

  /**
   * Номер кассового/фискального чека.
   */
  receiptNumber: string;

  /**
   * Итоговая сумма к оплате деньгами (тенге).
   */
  totalPaidKzt: number;

  /**
   * Размер скидки, оплаченной бонусными баллами (тенге).
   */
  discountKzt: number;

  /**
   * Сумма начисленного кешбэка (3% от суммы, оплаченной деньгами, тенге).
   */
  earnedCashbackKzt: number;

  /**
   * Новый актуальный баланс бонусов после проведения операции (тенге).
   */
  newBalanceKzt: number;

  /**
   * Фактическая ставка начисленного кешбэка в процентах (зависит от уровня
   * клиента: Гость 2%, Постоянный клиент 3%, Друг Доктора 5%). По умолчанию 3.
   */
  cashbackRatePercent?: number;
}

/**
 * Входные данные для предупреждения о скором сгорании партии бонусов (за 14 дней).
 */
export interface ExpiryWarningMessageData {
  customerName?: string;
  /** Сумма бонусов, которая сгорит (тенге). */
  amountKzt: number;
  /** Через сколько дней сгорит (обычно 14). */
  daysLeft: number;
  /** Дата сгорания в формате ДД.ММ.ГГГГ. */
  expiresAtLabel: string;
}

/**
 * Входные данные для поздравления клиента с повышением уровня лояльности.
 */
export interface TierUpgradeMessageData {
  customerName?: string;
  /** Название нового уровня («Постоянный клиент», «Друг Доктора»). */
  tierName: string;
  /** Новая ставка кешбэка в процентах. */
  cashbackRatePercent: number;
}

/**
 * Входные данные для алерта владельцу о приближении/превышении бюджета
 * программы лояльности (расход бонусов / выручка).
 */
export interface BudgetAlertMessageData {
  /** "WARNING" (2.5%) или "CRITICAL" (3%). */
  level: "WARNING" | "CRITICAL";
  /** Дата в формате ДД.ММ.ГГГГ (Алматы). */
  date: string;
  /** Текущее отношение расхода бонусов к выручке, в процентах (например 2.7). */
  ratioPercent: number;
  totalRevenueKzt: number;
  totalBonusDiscountKzt: number;
}

/**
 * Входные данные для формирования ежедневного вечернего отчета владельцу/руководителю в 19:00.
 */
export interface DailyReportData {
  /**
   * Дата отчета в формате ДД.ММ.ГГГГ или ГГГГ-ММ-ДД.
   */
  date: string;

  /**
   * Суммарная выручка кассы за смену (тенге).
   */
  totalRevenueKzt: number;

  /**
   * Суммарный объем скидок, предоставленных бонусами (тенге).
   */
  totalBonusDiscountKzt: number;

  /**
   * Общее количество пробитых чеков за день.
   */
  receiptCount: number;

  /**
   * Количество зарегистрированных новых клиентов за день.
   */
  newCustomersCount: number;
}

/**
 * Форматирует уведомление о совершенной покупке и изменении бонусного баланса.
 *
 * Пример вывода:
 * 🏥 «Домашний доктор»
 * Чек №1042
 * Сумма покупки: 15000 ₸
 * Скидка бонусами: 2000 ₸
 * Начислено кешбэка 3%: +390 ₸
 * Ваш баланс: 1390 ₸
 * Спасибо за покупку! 1 бонус = 1 тенге.
 *
 * @param data - Данные кассового чека и баланса бонусов.
 * @returns Готовый текст сообщения для отправки в WhatsApp.
 */
export function formatReceiptMessage(data: ReceiptMessageData): string {
  const lines: string[] = ["🏥 «Домашний доктор»"];

  if (data.customerName && data.customerName.trim().length > 0) {
    lines.push(`Здравствуйте, ${data.customerName.trim()}!`);
  }

  const cashbackRatePercent = data.cashbackRatePercent ?? 3;

  lines.push(
    `Чек №${data.receiptNumber}`,
    `Сумма покупки: ${Math.round(data.totalPaidKzt)} ₸`,
    `Скидка бонусами: ${Math.round(data.discountKzt)} ₸`,
    `Начислено кешбэка ${cashbackRatePercent}%: +${Math.round(data.earnedCashbackKzt)} ₸`,
    `Ваш баланс: ${Math.round(data.newBalanceKzt)} ₸`,
    "Спасибо за покупку! 1 бонус = 1 тенге.",
  );

  return lines.join("\n");
}

/**
 * Форматирует ответ на команду «Баланс» или плановый запрос остатка бонусов.
 *
 * Пример вывода:
 * 🏥 «Домашний доктор»
 * Ваш бонусный баланс: 2500 ₸
 * Вы можете оплатить бонусами до 50% стоимости любой медтехники и ортопедии.
 *
 * @param balanceKzt - Текущий баланс бонусов клиента (тенге).
 * @returns Готовый текст сообщения для отправки в WhatsApp.
 */
export function formatBalanceMessage(
  balanceKzt: number,
  maxRedemptionPercent: number = 15,
): string {
  return [
    "🏥 «Домашний доктор»",
    `Ваш бонусный баланс: ${Math.round(balanceKzt)} ₸`,
    `Вы можете оплатить бонусами до ${maxRedemptionPercent}% стоимости любой медтехники и ортопедии.`,
  ].join("\n");
}

/**
 * Форматирует сообщение с одноразовым OTP-кодом для подтверждения списания бонусов на кассе.
 *
 * Пример вывода:
 * 🏥 «Домашний доктор»
 * Код подтверждения списания бонусов: 4821
 * Действителен 120 сек. Не сообщайте никому, кроме кассира.
 *
 * @param otpCode - Четырехзначный проверочный код.
 * @param ttlSeconds - Время жизни кода в секундах (по умолчанию: 120 сек).
 * @returns Готовый текст сообщения для отправки в WhatsApp.
 */
export function formatOtpMessage(otpCode: string, ttlSeconds: number = 120): string {
  return [
    "🏥 «Домашний доктор»",
    `Код подтверждения списания бонусов: ${otpCode.trim()}`,
    `Действителен ${ttlSeconds} сек. Не сообщайте никому, кроме кассира.`,
  ].join("\n");
}

/**
 * Форматирует ежедневный вечерний отчет по кассовой смене для владельца бизнеса.
 *
 * Пример вывода:
 * 📊 Вечерний отчет «Домашний доктор» за 22.12.2026
 * 💰 Выручка кассы: 245000 ₸
 * 🎁 Скидки бонусами: 18500 ₸
 * 🧾 Количество чеков: 38
 * 👥 Новых клиентов: 6
 *
 * @param report - Агрегированные метрики за рабочий день.
 * @returns Готовый текст сообщения для отправки в WhatsApp.
 */
export function formatDailyReportMessage(report: DailyReportData): string {
  return [
    `📊 Вечерний отчет «Домашний доктор» за ${report.date}`,
    `💰 Выручка кассы: ${Math.round(report.totalRevenueKzt)} ₸`,
    `🎁 Скидки бонусами: ${Math.round(report.totalBonusDiscountKzt)} ₸`,
    `🧾 Количество чеков: ${report.receiptCount}`,
    `👥 Новых клиентов: ${report.newCustomersCount}`,
  ].join("\n");
}

/**
 * Форматирует ответ клиенту на WhatsApp-команду «Баланс».
 *
 * Пример вывода:
 * 🏥 «Домашний доктор»
 * Ваш баланс: 1500 бонусов. Вы можете оплатить до 50% чека
 *
 * @param balance - Текущий баланс бонусов клиента.
 */
export function formatBalanceReplyMessage(
  balance: number,
  maxRedemptionPercent: number = 15,
): string {
  return [
    "🏥 «Домашний доктор»",
    `Ваш баланс: ${Math.round(balance)} бонусов. Вы можете оплатить до ${maxRedemptionPercent}% чека`,
  ].join("\n");
}

/**
 * Форматирует предупреждение клиенту о скором сгорании партии бонусов (за 14 дней до TTL).
 *
 * Пример вывода:
 * 🏥 «Домашний доктор»
 * ⏳ 500 ₸ бонусов сгорит через 14 дней (до 05.01.2027).
 * Успейте воспользоваться ими при следующей покупке!
 */
export function formatExpiryWarningMessage(data: ExpiryWarningMessageData): string {
  const lines: string[] = ["🏥 «Домашний доктор»"];
  if (data.customerName && data.customerName.trim().length > 0) {
    lines.push(`Здравствуйте, ${data.customerName.trim()}!`);
  }
  lines.push(
    `⏳ ${Math.round(data.amountKzt)} ₸ бонусов сгорит через ${data.daysLeft} дн. (до ${data.expiresAtLabel}).`,
    "Успейте воспользоваться ими при следующей покупке!",
  );
  return lines.join("\n");
}

/**
 * Форматирует поздравление клиента с повышением уровня лояльности.
 *
 * Пример вывода:
 * 🏥 «Домашний доктор»
 * 🎉 Поздравляем! Вам присвоен уровень «Друг Доктора».
 * Теперь вы получаете кешбэк 5% с каждой покупки.
 */
export function formatTierUpgradeMessage(data: TierUpgradeMessageData): string {
  const lines: string[] = ["🏥 «Домашний доктор»"];
  if (data.customerName && data.customerName.trim().length > 0) {
    lines.push(`Здравствуйте, ${data.customerName.trim()}!`);
  }
  lines.push(
    `🎉 Поздравляем! Вам присвоен уровень «${data.tierName}».`,
    `Теперь вы получаете кешбэк ${data.cashbackRatePercent}% с каждой покупки.`,
  );
  return lines.join("\n");
}

/**
 * Форматирует алерт владельцу о приближении/превышении бюджета программы лояльности.
 *
 * Пример вывода:
 * 🚨 КРИТИЧНО: бюджет бонусной программы за 22.12.2026
 * Расход бонусов / выручка: 3.2% (порог 3%)
 * Выручка: 245000 ₸, скидки бонусами: 7840 ₸
 */
export function formatBudgetAlertMessage(data: BudgetAlertMessageData): string {
  const icon = data.level === "CRITICAL" ? "🚨 КРИТИЧНО" : "⚠️ Предупреждение";
  return [
    `${icon}: бюджет бонусной программы «Домашний доктор» за ${data.date}`,
    `Расход бонусов / выручка: ${data.ratioPercent.toFixed(1)}%`,
    `Выручка: ${Math.round(data.totalRevenueKzt)} ₸, скидки бонусами: ${Math.round(data.totalBonusDiscountKzt)} ₸`,
  ].join("\n");
}

/**
 * Ответ на команду «Баланс» для номера, которого нет в базе клиентов.
 */
export function formatUnknownCustomerBalanceMessage(): string {
  return [
    "🏥 «Домашний доктор»",
    "Ваш баланс: 0 бонусов. Мы не нашли вас в бонусной программе.",
    "Назовите свой номер телефона на кассе, и вы станете участником программы.",
  ].join("\n");
}
