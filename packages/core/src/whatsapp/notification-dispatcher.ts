import pino from "pino";
import { BaileysClient } from "./baileys-client.ts";
import type { SendWhatsAppResult } from "./types.ts";
import {
  type BudgetAlertMessageData,
  type DailyReportData,
  type ExpiryWarningMessageData,
  type ReceiptMessageData,
  type TierUpgradeMessageData,
  formatBalanceMessage,
  formatBudgetAlertMessage,
  formatDailyReportMessage,
  formatExpiryWarningMessage,
  formatOtpMessage,
  formatReceiptMessage,
  formatTierUpgradeMessage,
} from "./templates.ts";

const log = pino({ name: "whatsapp-dispatcher" });

/**
 * Неблокирующий фоновый диспетчер уведомлений WhatsApp центра медтехники
 * «Домашний доктор» («Бонусная Система 24»).
 *
 * Ключевые архитектурные принципы:
 * - Кассовые операции (печать чека, списание, фискализация) НИКОГДА не блокируются
 *   отправкой сообщений покупателям. Метод `sendAsync` немедленно возвращает управление.
 * - Любые сетевые сбои WhatsApp или таймауты логируются на русском языке,
 *   но не выбрасывают исключений наружу.
 * - Для кассовых OTP-кодов и вечерних отчетов владельцу предоставляются методы с Promise,
 *   позволяющие при необходимости отобразить статус отправки в интерфейсе.
 */
export class WhatsAppNotificationDispatcher {
  readonly client: BaileysClient;

  /**
   * @param client - Экземпляр HTTP-клиента Baileys (по умолчанию создается новый с дефолтными настройками).
   */
  constructor(client: BaileysClient = new BaileysClient()) {
    this.client = client;
  }

  /**
   * Запускает неблокирующую фоновую отправку сообщения WhatsApp.
   * Немедленно возвращает управление вызывающему потоку (кассе), не дожидаясь ответа сети.
   *
   * @param phone - Номер телефона получателя.
   * @param text - Текст сообщения.
   */
  sendAsync(phone: string, text: string): void {
    void Promise.resolve()
      .then(async () => {
        try {
          const result = await this.client.sendText(phone, text);
          if (result.success) {
            log.info(
              { to: result.sentTo, durationMs: result.durationMs },
              "[WhatsApp/Диспетчер] Фоновое уведомление успешно доставлено в бот",
            );
          } else {
            log.warn(
              {
                to: result.sentTo,
                error: result.error,
                durationMs: result.durationMs,
              },
              "[WhatsApp/Диспетчер] Фоновое уведомление не доставлено (касса работает штатно)",
            );
          }
        } catch (err) {
          log.error(
            { phone, error: err instanceof Error ? err.message : String(err) },
            "[WhatsApp/Диспетчер] Непредвиденный сбой в фоновом потоке отправки",
          );
        }
      })
      .catch((err) => {
        log.error(
          { phone, error: err instanceof Error ? err.message : String(err) },
          "[WhatsApp/Диспетчер] Критический сбой unhandledRejection в фоне WhatsApp",
        );
      });
  }

  /**
   * Отправляет электронный чек и состояние бонусов клиенту в фоновом неблокирующем режиме.
   * Кассир не испытывает никаких задержек при оформлении покупки.
   *
   * @param phone - Номер телефона клиента.
   * @param data - Данные чека и начисленных/списанных бонусов.
   */
  notifyReceipt(phone: string, data: ReceiptMessageData): void {
    const text = formatReceiptMessage(data);
    log.info(
      { phone, receiptNumber: data.receiptNumber },
      "[WhatsApp/Диспетчер] Запуск фоновой отправки чека покупателю",
    );
    this.sendAsync(phone, text);
  }

  /**
   * Отправляет 4-значный проверочный OTP-код для подтверждения списания бонусов.
   * Метод асинхронный, так как кассир ожидает подтверждение отправки кода клиенту.
   *
   * @param phone - Номер телефона клиента.
   * @param code - Одноразовый код (обычно 4 цифры).
   * @param ttlSeconds - Срок действия кода в секундах (по умолчанию 120 сек).
   * @returns Результат отправки SendWhatsAppResult.
   */
  async notifyOtp(
    phone: string,
    code: string,
    ttlSeconds: number = 120,
  ): Promise<SendWhatsAppResult> {
    const text = formatOtpMessage(code, ttlSeconds);
    log.info(
      { phone },
      "[WhatsApp/Диспетчер] Отправка проверочного OTP-кода списания бонусов...",
    );

    const result = await this.client.sendText(phone, text);
    if (result.success) {
      log.info(
        { to: result.sentTo, durationMs: result.durationMs },
        "[WhatsApp/Диспетчер] OTP-код успешно передан клиенту",
      );
    } else {
      log.warn(
        { to: result.sentTo, error: result.error, durationMs: result.durationMs },
        "[WhatsApp/Диспетчер] Сбой отправки OTP-кода (клиент может запросить повтор)",
      );
    }

    return result;
  }

  /**
   * Отправляет ежедневный сводный вечерний отчет владельцу аптеки в 19:00.
   *
   * @param ownerPhone - Телефон владельца / управляющего аптекой.
   * @param data - Данные отчета за день (выручка, скидки, число чеков, новые клиенты).
   * @returns Результат отправки SendWhatsAppResult.
   */
  async notifyDailyReport(
    ownerPhone: string,
    data: DailyReportData,
  ): Promise<SendWhatsAppResult> {
    const text = formatDailyReportMessage(data);
    log.info(
      { ownerPhone, date: data.date },
      "[WhatsApp/Диспетчер] Отправка вечернего отчета владельцу аптеки...",
    );

    const result = await this.client.sendText(ownerPhone, text);
    if (result.success) {
      log.info(
        { to: result.sentTo, durationMs: result.durationMs },
        "[WhatsApp/Диспетчер] Вечерний отчет успешно доставлен владельцу",
      );
    } else {
      log.warn(
        {
          to: result.sentTo,
          error: result.error,
          durationMs: result.durationMs,
        },
        "[WhatsApp/Диспетчер] Не удалось доставить вечерний отчет владельцу",
      );
    }

    return result;
  }

  /**
   * Отправляет ответ на команду «Баланс» (с информацией о возможности оплатить до 50% чека).
   *
   * @param phone - Номер телефона клиента.
   * @param balanceKzt - Текущий баланс бонусов в тенге.
   * @returns Результат отправки SendWhatsAppResult.
   */
  async notifyBalance(
    phone: string,
    balanceKzt: number,
  ): Promise<SendWhatsAppResult> {
    const text = formatBalanceMessage(balanceKzt);
    log.info(
      { phone, balanceKzt },
      "[WhatsApp/Диспетчер] Отправка информации о балансе бонусов...",
    );

    return this.client.sendText(phone, text);
  }

  /**
   * Отправляет информацию о балансе бонусов в неблокирующем фоновом режиме.
   *
   * @param phone - Номер телефона клиента.
   * @param balanceKzt - Текущий баланс бонусов в тенге.
   */
  notifyBalanceAsync(phone: string, balanceKzt: number): void {
    const text = formatBalanceMessage(balanceKzt);
    this.sendAsync(phone, text);
  }

  /**
   * Отправляет клиенту предупреждение о скором сгорании партии бонусов (за 14 дней),
   * в фоновом неблокирующем режиме (вызывается из cron-задачи, не из кассы).
   */
  notifyExpiryWarningAsync(phone: string, data: ExpiryWarningMessageData): void {
    const text = formatExpiryWarningMessage(data);
    log.info(
      { phone, amountKzt: data.amountKzt, daysLeft: data.daysLeft },
      "[WhatsApp/Диспетчер] Запуск фоновой отправки предупреждения о сгорании бонусов",
    );
    this.sendAsync(phone, text);
  }

  /**
   * Отправляет клиенту поздравление с повышением уровня лояльности
   * в фоновом неблокирующем режиме (касса не ждет ответа).
   */
  notifyTierUpgradeAsync(phone: string, data: TierUpgradeMessageData): void {
    const text = formatTierUpgradeMessage(data);
    log.info(
      { phone, tierName: data.tierName },
      "[WhatsApp/Диспетчер] Запуск фоновой отправки поздравления с повышением уровня",
    );
    this.sendAsync(phone, text);
  }

  /**
   * Отправляет владельцу алерт о приближении/превышении бюджета программы лояльности
   * (расход бонусов / выручка). Асинхронный метод с Promise — вызывающий код (cron
   * или фоновая проверка после коммита) может залогировать результат доставки.
   */
  async notifyBudgetAlert(
    ownerPhone: string,
    data: BudgetAlertMessageData,
  ): Promise<SendWhatsAppResult> {
    const text = formatBudgetAlertMessage(data);
    log.info(
      { ownerPhone, level: data.level, ratioPercent: data.ratioPercent },
      "[WhatsApp/Диспетчер] Отправка алерта владельцу о бюджете бонусной программы...",
    );

    const result = await this.client.sendText(ownerPhone, text);
    if (result.success) {
      log.info(
        { to: result.sentTo, durationMs: result.durationMs },
        "[WhatsApp/Диспетчер] Алерт по бюджету успешно доставлен владельцу",
      );
    } else {
      log.warn(
        { to: result.sentTo, error: result.error, durationMs: result.durationMs },
        "[WhatsApp/Диспетчер] Не удалось доставить алерт по бюджету владельцу",
      );
    }

    return result;
  }
}

/**
 * Фабричная функция для создания экземпляра WhatsAppNotificationDispatcher.
 *
 * @param client - Необязательный экземпляр BaileysClient.
 * @returns Новый экземпляр WhatsAppNotificationDispatcher.
 */
export function createWhatsAppNotificationDispatcher(
  client?: BaileysClient,
): WhatsAppNotificationDispatcher {
  return new WhatsAppNotificationDispatcher(client);
}
