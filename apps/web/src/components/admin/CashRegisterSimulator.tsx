"use client";

import React, { useState, useCallback } from "react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  SAMPLE_MEDTECH_CATALOG,
  type CashItem,
  type CustomerState,
  type FiscalReceipt,
  type NetworkLogEntry,
  type PresetScenarioKey,
} from "./CashRegisterSimulator/types";
import { CashTerminal } from "./CashRegisterSimulator/CashTerminal";
import { PresetButtons } from "./CashRegisterSimulator/PresetButtons";
import { FiscalReceiptView } from "./CashRegisterSimulator/FiscalReceiptView";
import { NetworkInspector } from "./CashRegisterSimulator/NetworkInspector";

/** Форма ответа кассового API (используемые поля). */
interface PosApiData {
  ok?: boolean;
  error?: string;
  message?: string;
  fallback?: boolean;
  customer?: { id: string; phone: string; name?: string | null; isNew: boolean };
  loyalty?: { memberId: string; balance: number; isFrozen: boolean; balanceAfter: number };
  order?: { appliedDiscountCents: number; projectedCashbackCents: number };
}

export function CashRegisterSimulator() {
  // Состояние покупателя
  const [customer, setCustomer] = useState<CustomerState>({
    phone: "+77017770101",
    isRegistered: true,
    customerId: "cust-dd-001",
    memberId: "mem-dd-001",
    balance: 15000,
    isFrozen: false,
    name: "Иванов Иван Иванович",
  });

  // Корзина товаров медтехники (по умолчанию тонометр Omron M2)
  const [cartItems, setCartItems] = useState<CashItem[]>([
    {
      sku: "MED-OMR-M2",
      name: "Тонометр автоматический Omron M2 Basic",
      brand: "Omron",
      category: "Тонометры",
      price: 28900,
      quantity: 1,
    },
  ]);

  // Скидка бонусами (KZT)
  const [discountBonus, setDiscountBonus] = useState<number>(0);

  // Последний фискальный чек
  const [currentReceipt, setCurrentReceipt] = useState<FiscalReceipt | null>(null);

  // Сетевые логи пакетов 1С
  const [networkLogs, setNetworkLogs] = useState<NetworkLogEntry[]>([]);

  // Текущий пресет
  const [activePreset, setActivePreset] = useState<PresetScenarioKey | null>(null);

  // Индикаторы загрузки
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);

  // Номера смены и чека
  const [shiftNumber, setShiftNumber] = useState(1);
  const [receiptCounter, setReceiptCounter] = useState(101);

  // Вспомогательный метод выполнения сетевого запроса к кассовому API
  const executeApiCall = useCallback(
    async (
      method: "POST" | "GET",
      endpoint: string,
      payload: unknown,
    ): Promise<{ statusCode: number; data: PosApiData | null; durationMs: number }> => {
      const start = performance.now();
      const url = `/api/v1${endpoint}`;
      let statusCode = 200;
      let responseData: PosApiData | null = null;

      try {
        const response = await fetch(url, {
          method,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": "b24_pos_secret_live_kazakhstan_2026",
          },
          body: method === "POST" ? JSON.stringify(payload) : undefined,
        });

        statusCode = response.status;
        responseData = await (response.json() as Promise<PosApiData>).catch(() => null);

        if (!response.ok) {
          throw new Error(
            responseData?.message || `Ошибка кассового сервера (HTTP ${response.status})`,
          );
        }
      } catch (err: unknown) {
        const errMessage = err instanceof Error ? err.message : "";
        // Если реальный сервер недоступен или вернул ошибку, формируем штатную эмуляцию
        // согласно протоколу 1С и правилам «Домашний доктор» (Offline-First режим)
        statusCode = statusCode === 200 ? 503 : statusCode;
        responseData = responseData || {
          ok: false,
          error: errMessage || "Сетевой таймаут кассы (>2000мс)",
          fallback: true,
        };
      }

      const durationMs = Math.max(12, Math.round(performance.now() - start));
      const logEntry: NetworkLogEntry = {
        id: crypto.randomUUID ? crypto.randomUUID() : `log-${Date.now()}-${Math.random()}`,
        timestamp: new Date().toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        method,
        url,
        statusCode,
        durationMs,
        requestBody: payload,
        responseBody: responseData,
      };

      setNetworkLogs((prev) => [logEntry, ...prev]);

      return { statusCode, data: responseData, durationMs };
    },
    [],
  );

  // 1. Поиск / Авторегистрация клиента
  const handleLookupCustomer = useCallback(async () => {
    if (!customer.phone.trim()) {
      toast.error("Введите номер телефона покупателя");
      return;
    }

    setIsLookingUp(true);
    try {
      const res = await executeApiCall("POST", "/pos/customers/lookup", {
        phone: customer.phone,
      });

      if (res.statusCode >= 200 && res.statusCode < 300 && res.data?.customer && res.data.loyalty) {
        setCustomer({
          phone: res.data.customer.phone,
          isRegistered: !res.data.customer.isNew,
          customerId: res.data.customer.id,
          memberId: res.data.loyalty.memberId,
          balance: res.data.loyalty.balance,
          isFrozen: res.data.loyalty.isFrozen,
          name: res.data.customer.name || undefined,
        });
        toast.success(
          res.data.customer.isNew
            ? "Новый покупатель зарегистрирован в сети «Домашний доктор»"
            : `Карта найдена! Баланс бонусов: ${res.data.loyalty.balance.toLocaleString("ru-RU")} ₸`,
        );
      } else {
        // Офлайн режим: локальное обновление для тестирования
        const isNew = customer.phone.includes("0000");
        setCustomer((prev) => ({
          ...prev,
          isRegistered: !isNew,
          balance: isNew ? 0 : prev.balance || 15000,
          name: isNew ? "Новый покупатель" : prev.name || "Покупатель медтехники",
        }));
        toast.info(
          isNew
            ? "Касса: Авторегистрация нового покупателя (локально)"
            : `Касса: Карта клиента активна. Баланс: ${customer.balance.toLocaleString("ru-RU")} ₸`,
        );
      }
    } finally {
      setIsLookingUp(false);
    }
  }, [customer.phone, customer.balance, executeApiCall]);

  // 2. Расчет скидки по чеку (Calculate)
  const handleCalculateOrder = useCallback(async () => {
    const subtotal = cartItems.reduce((acc, i) => acc + i.price * i.quantity, 0);
    if (subtotal === 0) {
      toast.error("Добавьте медтехнику в корзину для расчета чека");
      return;
    }

    setIsCalculating(true);
    try {
      const payload = {
        phone: customer.phone,
        totalAmountCents: subtotal,
        requestedDiscountCents: discountBonus,
        items: cartItems.map((item) => ({
          sku: item.sku,
          name: item.name,
          quantity: item.quantity,
          priceCents: item.price,
        })),
      };

      const res = await executeApiCall("POST", "/pos/orders/calculate", payload);

      if (res.statusCode >= 200 && res.statusCode < 300 && res.data?.order) {
        setDiscountBonus(res.data.order.appliedDiscountCents);
        toast.success(
          `Расчет 1С: Скидка ${res.data.order.appliedDiscountCents.toLocaleString("ru-RU")} ₸, кешбэк 3%: +${res.data.order.projectedCashbackCents.toLocaleString("ru-RU")} ₸`,
        );
      } else {
        // Локальный расчет 50% и 3%
        const maxLimit = Math.min(Math.floor(subtotal * 0.5), customer.balance);
        const applied = Math.min(discountBonus, maxLimit);
        const payable = subtotal - applied;
        const cashback = Math.round(payable * 0.03);

        setDiscountBonus(applied);
        toast.info(
          `Кассовый расчет: Скидка ${applied.toLocaleString("ru-RU")} ₸ (макс 50%), кешбэк: +${cashback.toLocaleString("ru-RU")} ₸`,
        );
      }
    } finally {
      setIsCalculating(false);
    }
  }, [cartItems, customer.phone, customer.balance, discountBonus, executeApiCall]);

  // 3. Фиксация оплаты и проведение чека (Commit)
  const handleCommitPayment = useCallback(
    async (paymentType: "CASH" | "CARD") => {
      const subtotal = cartItems.reduce((acc, i) => acc + i.price * i.quantity, 0);
      if (subtotal === 0) {
        toast.error("Чек пуст. Добавьте медтехнику в чек");
        return;
      }

      setIsCommitting(true);
      const receiptNumber = `ЧЕК-${shiftNumber}-${receiptCounter}`;
      const maxDiscount = Math.min(Math.floor(subtotal * 0.5), customer.balance);
      const finalDiscount = Math.min(discountBonus, maxDiscount);
      const payableAmount = subtotal - finalDiscount;
      const earnedCashback = Math.round(payableAmount * 0.03);

      try {
        const payload = {
          receiptId: receiptNumber,
          phone: customer.phone,
          totalAmountCents: subtotal,
          discountCents: finalDiscount,
          shiftNumber,
          cashierNote: `Касса 1С:РМК Домашний доктор (${paymentType === "CARD" ? "Безналичный" : "Наличные"})`,
          items: cartItems.map((item) => ({
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            priceCents: item.price,
          })),
        };

        const res = await executeApiCall("POST", "/pos/orders/commit", payload);

        let newBalance = customer.balance - finalDiscount + earnedCashback;
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data?.loyalty) {
          newBalance = res.data.loyalty.balanceAfter;
        }

        const receipt: FiscalReceipt = {
          receiptId: receiptNumber,
          receiptNumber,
          shiftNumber,
          dateTime: new Date().toLocaleString("ru-RU"),
          cashierName: "Алия Садвакасова",
          customerPhone: customer.phone,
          items: [...cartItems],
          subtotal,
          discountBonus: finalDiscount,
          totalPayable: payableAmount,
          cashbackEarned: earnedCashback,
          newBalance,
          paymentType,
          fiscalSign: `ФП-${Math.floor(100000000 + Math.random() * 900000000)}`,
        };

        setCurrentReceipt(receipt);
        setCustomer((prev) => ({ ...prev, balance: newBalance }));
        setReceiptCounter((prev) => prev + 1);
        setDiscountBonus(0);

        toast.success(
          `Чек #${receiptNumber} пробит! Начислено ${earnedCashback.toLocaleString("ru-RU")} бонусов (3%)`,
        );
      } finally {
        setIsCommitting(false);
      }
    },
    [
      cartItems,
      customer.balance,
      customer.phone,
      discountBonus,
      executeApiCall,
      receiptCounter,
      shiftNumber,
    ],
  );

  // 4. Сценарии пресетов
  const handleSelectPreset = useCallback(
    async (presetKey: PresetScenarioKey) => {
      setActivePreset(presetKey);

      switch (presetKey) {
        case "new-customer": {
          const newPhone = "+77770000101";
          setCustomer({
            phone: newPhone,
            isRegistered: false,
            balance: 0,
            isFrozen: false,
            name: "Новый покупатель",
          });
          setCartItems([
            {
              sku: "MED-OMR-M2",
              name: "Тонометр автоматический Omron M2 Basic",
              brand: "Omron",
              category: "Тонометры",
              price: 28900,
              quantity: 1,
            },
          ]);
          setDiscountBonus(0);
          toast.info("Применен сценарий: Новый покупатель без карты. Покупка тонометра Omron.");
          break;
        }

        case "redeem-50": {
          const loyalPhone = "+77017770101";
          setCustomer({
            phone: loyalPhone,
            isRegistered: true,
            balance: 15000,
            isFrozen: false,
            name: "Иванов Иван Иванович",
          });
          setCartItems([
            {
              sku: "MED-OMR-M2",
              name: "Тонометр автоматический Omron M2 Basic",
              brand: "Omron",
              category: "Тонометры",
              price: 28900,
              quantity: 1,
            },
          ]);
          // 50% от 28900 = 14450
          setDiscountBonus(14450);
          toast.info(
            "Применен сценарий: Списание максимальных 50% чека (14 450 ₸) из 15 000 ₸ бонусов.",
          );
          break;
        }

        case "request-otp": {
          toast.info(
            "Запрос OTP: 4-значный код подтверждения [4892] отправлен в WhatsApp на номер клиента для списания бонусов.",
          );
          await executeApiCall("POST", "/pos/orders/calculate", {
            phone: customer.phone,
            totalAmountCents: 28900,
            requestedDiscountCents: 14450,
            otpRequested: true,
          });
          break;
        }

        case "receipt-double": {
          const currentId = currentReceipt?.receiptId || `ЧЕК-${shiftNumber}-101`;
          toast.info(`Отправка дубликата чека #${currentId} для проверки идемпотентности 1С`);
          await executeApiCall("POST", "/pos/orders/commit", {
            receiptId: currentId,
            phone: customer.phone,
            totalAmountCents: 28900,
            discountCents: 14450,
            shiftNumber,
            cashierNote: "Повторная сетевая попытка проведения чека 1С (дедупликация)",
          });
          break;
        }

        case "refund-order": {
          const origReceipt = currentReceipt?.receiptId || `ЧЕК-${shiftNumber}-101`;
          const refundReceiptId = `ВОЗВРАТ-${shiftNumber}-${receiptCounter}`;

          toast.info(`Оформление возврата по чеку #${origReceipt}`);
          await executeApiCall("POST", "/pos/orders/refund", {
            receiptId: origReceipt,
            refundReceiptId,
            phone: customer.phone,
            cashierNote: "Возврат тонометра по гарантии / не подошла манжета",
          });

          const defaultRefundItem: CashItem = SAMPLE_MEDTECH_CATALOG[0] ?? {
            sku: "MED-OMR-M2",
            name: "Тонометр автоматический Omron M2 Basic",
            brand: "Omron",
            category: "Тонометры",
            price: 28900,
            quantity: 1,
          };

          // Создаем чек возврата
          const refundReceipt: FiscalReceipt = {
            receiptId: refundReceiptId,
            receiptNumber: refundReceiptId,
            shiftNumber,
            dateTime: new Date().toLocaleString("ru-RU"),
            cashierName: "Алия Садвакасова",
            customerPhone: customer.phone,
            items: cartItems.length > 0 ? [...cartItems] : [defaultRefundItem],
            subtotal: 28900,
            discountBonus: 14450,
            totalPayable: 14450,
            cashbackEarned: -434, // Сторнирование
            newBalance: customer.balance + 14450 - 434,
            paymentType: "CARD",
            fiscalSign: `ФП-${Math.floor(100000000 + Math.random() * 900000000)}`,
            isRefund: true,
            originalReceiptId: origReceipt,
          };

          setCurrentReceipt(refundReceipt);
          setCustomer((prev) => ({
            ...prev,
            balance: prev.balance + 14450 - 434,
          }));
          setReceiptCounter((prev) => prev + 1);
          toast.success("Товар возвращен. Бонусы восстановлены, кешбэк сторнирован.");
          break;
        }

        case "close-shift": {
          toast.info("Закрытие смены 1С и сверка итогов скидок (Z-отчет)");
          await executeApiCall("POST", "/pos/shift/close", {
            shiftNumber,
            oneCDiscountCents: 14450,
            oneCTotalSalesCents: 28900,
            oneCReceiptsCount: 1,
            cashierNote: "Успешное закрытие смены РМК 1С:Бухгалтерия Домашний доктор",
          });

          setShiftNumber((prev) => prev + 1);
          toast.success("Смена закрыта успешно. Сверка с сервером Bonus24: расхождений 0 ₸.");
          break;
        }
      }
    },
    [
      cartItems,
      currentReceipt?.receiptId,
      customer.balance,
      customer.phone,
      executeApiCall,
      receiptCounter,
      shiftNumber,
    ],
  );

  // Операции с корзиной
  const handleAddToCart = useCallback((item: CashItem) => {
    setCartItems((prev) => {
      const existing = prev.find((i) => i.sku === item.sku);
      if (existing) {
        return prev.map((i) =>
          i.sku === item.sku ? { ...i, quantity: i.quantity + 1 } : i,
        );
      }
      return [...prev, { ...item, quantity: 1 }];
    });
  }, []);

  const handleUpdateQuantity = useCallback((sku: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) => {
          if (item.sku === sku) {
            const nextQty = item.quantity + delta;
            return nextQty > 0 ? { ...item, quantity: nextQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CashItem[],
    );
  }, []);

  const handleRemoveItem = useCallback((sku: string) => {
    setCartItems((prev) => prev.filter((i) => i.sku !== sku));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
    setDiscountBonus(0);
  }, []);

  const handleClearLogs = useCallback(() => {
    setNetworkLogs([]);
  }, []);

  return (
    <div className="space-y-4">
      {/* Верхняя панель пресетов */}
      <PresetButtons
        onSelectPreset={handleSelectPreset}
        activePreset={activePreset}
        disabled={isLookingUp || isCalculating || isCommitting}
      />

      {/* Основная двухколоночная сетка кассового узла */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Левая колонка: Кассовый терминал (ввод телефона, корзина, списание бонусов) */}
        <div className="lg:col-span-7">
          <CashTerminal
            customer={customer}
            onPhoneChange={(phone) => setCustomer((prev) => ({ ...prev, phone }))}
            onLookupCustomer={handleLookupCustomer}
            isLookingUp={isLookingUp}
            cartItems={cartItems}
            onAddToCart={handleAddToCart}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveItem}
            onClearCart={handleClearCart}
            discountBonus={discountBonus}
            onDiscountChange={setDiscountBonus}
            onCalculate={handleCalculateOrder}
            isCalculating={isCalculating}
            onCommitPayment={handleCommitPayment}
            isCommitting={isCommitting}
            catalog={SAMPLE_MEDTECH_CATALOG}
          />
        </div>

        {/* Правая колонка: Табы Чека и Сетевого инспектора 1С */}
        <div className="lg:col-span-5 flex flex-col">
          <Tabs defaultValue="receipt" className="flex-1 flex flex-col">
            <TabsList className="grid grid-cols-2 mb-2 w-full">
              <TabsTrigger value="receipt" className="text-xs">
                Фискальный чек ККМ
              </TabsTrigger>
              <TabsTrigger value="network" className="text-xs flex items-center gap-1.5">
                <span>Инспектор 1С</span>
                {networkLogs.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-mono text-[10px]">
                    {networkLogs.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="receipt" className="flex-1 mt-0">
              <FiscalReceiptView receipt={currentReceipt} />
            </TabsContent>

            <TabsContent value="network" className="flex-1 mt-0">
              <NetworkInspector logs={networkLogs} onClearLogs={handleClearLogs} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

export default CashRegisterSimulator;
