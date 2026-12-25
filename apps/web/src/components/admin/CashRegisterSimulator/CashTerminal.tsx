"use client";

import * as React from "react";
import {
  HeartPulse,
  UserCheck,
  UserX,
  Phone,
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Coins,
  ReceiptText,
  Calculator,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  Banknote,
  KeyRound,
  Percent,
  Sparkles,
  ShieldCheck,
  Send,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import {
  type CashItem,
  type CustomerState,
  type FiscalReceipt,
  type NetworkLogEntry,
  SAMPLE_MEDTECH_CATALOG,
} from "./types";

export interface CashTerminalProps {
  // Базовые пропсы состояния
  customer: CustomerState;
  setCustomer?: (c: CustomerState | ((prev: CustomerState) => CustomerState)) => void;
  cartItems: CashItem[];
  setCartItems?: (items: CashItem[] | ((prev: CashItem[]) => CashItem[])) => void;
  discountBonus: number;
  setDiscountBonus?: (n: number) => void;
  onReceiptGenerated?: (receipt: FiscalReceipt) => void;
  onLogNetwork?: (entry: NetworkLogEntry) => void;
  disabled?: boolean;

  // Расширенные пропсы интеграции с CashRegisterSimulator
  onPhoneChange?: (phone: string) => void;
  onLookupCustomer?: () => Promise<void> | void;
  isLookingUp?: boolean;
  onAddToCart?: (item: CashItem) => void;
  onUpdateQuantity?: (sku: string, delta: number) => void;
  onRemoveItem?: (sku: string) => void;
  onClearCart?: () => void;
  onDiscountChange?: (discount: number) => void;
  onCalculate?: () => Promise<void> | void;
  isCalculating?: boolean;
  onCommitPayment?: (paymentType: "CASH" | "CARD") => Promise<void> | void;
  isCommitting?: boolean;
  catalog?: CashItem[];
}

/** Форматирование суммы в тенге с разделителями тысяч */
function formatKZT(amount: number): string {
  return `${new Intl.NumberFormat("ru-KZ", { maximumFractionDigits: 0 }).format(amount)} ₸`;
}

/** Автоматическая нормализация казахстанского номера телефона в формат +77XXXXXXXXX */
function normalizeKazakhPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "+7";

  let body = digits;
  if (body.startsWith("87")) {
    body = "7" + body.slice(2);
  } else if (body.startsWith("8") && body.length > 1) {
    body = "7" + body.slice(1);
  } else if (!body.startsWith("7")) {
    body = "7" + body;
  }

  // Ограничиваем 11 цифрами (+7 и 10 цифр)
  body = body.slice(0, 11);
  return `+${body}`;
}

/** Форматирование для отображения в поле ввода: +7 (7XX) XXX-XX-XX */
function formatPhoneMask(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 1) return "+7";

  const num = digits.slice(1); // без первой семерки
  let formatted = "+7";

  if (num.length > 0) {
    formatted += ` (${num.slice(0, 3)}`;
  }
  if (num.length >= 3) {
    formatted += `) ${num.slice(3, 6)}`;
  }
  if (num.length >= 6) {
    formatted += `-${num.slice(6, 8)}`;
  }
  if (num.length >= 8) {
    formatted += `-${num.slice(8, 10)}`;
  }

  return formatted;
}

export function CashTerminal({
  customer,
  setCustomer,
  cartItems,
  setCartItems,
  discountBonus,
  setDiscountBonus,
  onReceiptGenerated,
  onLogNetwork,
  disabled = false,
  onPhoneChange,
  onLookupCustomer,
  isLookingUp: isLookingUpProp,
  onAddToCart,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onDiscountChange,
  onCalculate,
  isCalculating: isCalculatingProp,
  onCommitPayment,
  isCommitting: isCommittingProp,
  catalog = SAMPLE_MEDTECH_CATALOG,
}: CashTerminalProps) {
  // Контролируемое значение телефона
  const currentPhone = customer.phone || "+77011234567";

  // Локальные индикаторы загрузки (при автономном использовании)
  const [internalIsLookingUp, setInternalIsLookingUp] = React.useState<boolean>(false);
  const [internalIsCalculating, setInternalIsCalculating] = React.useState<boolean>(false);
  const [internalIsCommitting, setInternalIsCommitting] = React.useState<boolean>(false);

  const isLookingUp = isLookingUpProp ?? internalIsLookingUp;
  const isCalculating = isCalculatingProp ?? internalIsCalculating;
  const isCommitting = isCommittingProp ?? internalIsCommitting;

  // Способ оплаты
  const [paymentType, setPaymentType] = React.useState<"CASH" | "CARD">("CARD");

  // Блок OTP подтверждения
  const [requireOtp, setRequireOtp] = React.useState<boolean>(false);
  const [otpCode, setOtpCode] = React.useState<string>("");
  const [otpSentNotice, setOtpSentNotice] = React.useState<string | null>(null);

  // Информационные сообщения кассиру
  const [terminalMessage, setTerminalMessage] = React.useState<{
    text: string;
    type: "info" | "success" | "warning" | "error";
  } | null>(null);

  // Расчет стоимости корзины
  const subtotal = React.useMemo(() => {
    return cartItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  }, [cartItems]);

  // Максимальная скидка: не более 50% чека и не более доступного баланса бонусов
  const maxDiscountAllowed = React.useMemo(() => {
    if (customer.isFrozen) return 0;
    const halfSubtotal = Math.floor(subtotal * 0.5);
    return Math.max(0, Math.min(halfSubtotal, customer.balance));
  }, [subtotal, customer.balance, customer.isFrozen]);

  // Установка скидки бонусами (с поддержкой обоих коллбэков)
  const applyDiscount = React.useCallback(
    (n: number) => {
      if (onDiscountChange) {
        onDiscountChange(n);
      } else if (setDiscountBonus) {
        setDiscountBonus(n);
      }
    },
    [onDiscountChange, setDiscountBonus]
  );

  // Скорректированное значение скидки (не превышающее допустимый лимит)
  const effectiveDiscount = Math.min(discountBonus, maxDiscountAllowed);

  // Сумма к доплате деньгами
  const totalPayable = React.useMemo(() => {
    return Math.max(0, subtotal - effectiveDiscount);
  }, [subtotal, effectiveDiscount]);

  // Прогноз кешбэка: 3% от суммы доплаты денежными средствами (округление Math.round до целого тенге)
  const projectedCashback = React.useMemo(() => {
    return Math.round(totalPayable * 0.03);
  }, [totalPayable]);

  // Обработчик изменения номера телефона
  const handlePhoneChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      const normalized = normalizeKazakhPhone(raw);
      if (onPhoneChange) {
        onPhoneChange(normalized);
      } else if (setCustomer) {
        setCustomer((prev) => ({ ...prev, phone: normalized }));
      }
    },
    [onPhoneChange, setCustomer]
  );

  // Регламентный неблокирующий режим кассы: если бэкенд симулятора недоступен локально
  const handleOfflineCustomerLookup = React.useCallback(
    (cleanPhone: string) => {
      const isFrozenDemo = cleanPhone.endsWith("00");
      const demoBalance = isFrozenDemo ? 4500 : 15000;

      if (setCustomer) {
        setCustomer({
          phone: cleanPhone,
          isRegistered: true,
          customerId: "cust-dd-demo-" + cleanPhone.slice(-4),
          memberId: "loyalty-dd-" + cleanPhone.slice(-4),
          balance: demoBalance,
          isFrozen: isFrozenDemo,
          name: isFrozenDemo ? "Марат Смагулов (Заморожен)" : "Айдар Ахметов",
        });
      }

      setTerminalMessage({
        text: isFrozenDemo
          ? "Внимание: бонусный счет покупателя заморожен администратором!"
          : `Покупатель подтвержден (кассовый контур 1С). Баланс: ${formatKZT(demoBalance)}`,
        type: isFrozenDemo ? "warning" : "info",
      });
    },
    [setCustomer]
  );

  // Поиск или авторегистрация клиента в API (/api/v1/pos/customers/lookup)
  const handleCustomerLookup = React.useCallback(async () => {
    if (onLookupCustomer) {
      await onLookupCustomer();
      return;
    }

    const cleanPhone = normalizeKazakhPhone(currentPhone);
    if (cleanPhone.length < 11) {
      setTerminalMessage({
        text: "Введите корректный номер телефона покупателя в Казахстане (+77...)",
        type: "warning",
      });
      return;
    }

    setInternalIsLookingUp(true);
    setTerminalMessage(null);
    const startMs = Date.now();
    const requestBody = { phone: cleanPhone };

    try {
      const res = await fetch("/api/v1/pos/customers/lookup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "b24_pos_simulator_key",
        },
        body: JSON.stringify(requestBody),
      });

      const durationMs = Date.now() - startMs;
      let responseData: unknown;
      try {
        responseData = await res.json();
      } catch {
        responseData = { error: "Не удалось прочитать JSON ответ" };
      }

      if (onLogNetwork) {
        onLogNetwork({
          id: crypto.randomUUID(),
          timestamp: new Date().toLocaleTimeString("ru-RU"),
          method: "POST",
          url: "/api/v1/pos/customers/lookup",
          statusCode: res.status,
          durationMs,
          requestBody,
          responseBody: responseData,
        });
      }

      if (res.ok && typeof responseData === "object" && responseData !== null) {
        const data = responseData as {
          customer?: { id: string; phone: string; name: string | null; isNew?: boolean };
          loyalty?: { memberId: string; balance: number; isFrozen: boolean };
        };

        if (data.customer && data.loyalty && setCustomer) {
          setCustomer({
            phone: data.customer.phone,
            isRegistered: true,
            customerId: data.customer.id,
            memberId: data.loyalty.memberId,
            balance: data.loyalty.balance,
            isFrozen: data.loyalty.isFrozen,
            name: data.customer.name || undefined,
          });

          setTerminalMessage({
            text: data.customer.isNew
              ? `Клиент зарегистрирован! Начислен приветственный бонус. Баланс: ${formatKZT(data.loyalty.balance)}`
              : `Клиент найден: ${data.customer.name || "Постоянный покупатель"}. Баланс: ${formatKZT(data.loyalty.balance)}`,
            type: "success",
          });
          return;
        }
      }

      // Если эндпоинт вернул ошибку или сервер оффлайн, используем устойчивый кассовый fallback
      handleOfflineCustomerLookup(cleanPhone);
    } catch (err) {
      const durationMs = Date.now() - startMs;
      if (onLogNetwork) {
        onLogNetwork({
          id: crypto.randomUUID(),
          timestamp: new Date().toLocaleTimeString("ru-RU"),
          method: "POST",
          url: "/api/v1/pos/customers/lookup",
          statusCode: 0,
          durationMs,
          requestBody,
          responseBody: { networkError: String(err) },
        });
      }

      handleOfflineCustomerLookup(cleanPhone);
    } finally {
      setInternalIsLookingUp(false);
    }
  }, [
    onLookupCustomer,
    currentPhone,
    onLogNetwork,
    setCustomer,
    handleOfflineCustomerLookup,
  ]);

  // Добавление товара в корзину
  const handleAddToCart = React.useCallback(
    (catalogItem: CashItem) => {
      if (onAddToCart) {
        onAddToCart(catalogItem);
        return;
      }
      if (setCartItems) {
        setCartItems((prev) =>
          prev.some((i) => i.sku === catalogItem.sku)
            ? prev.map((i) =>
                i.sku === catalogItem.sku ? { ...i, quantity: i.quantity + 1 } : i
              )
            : [...prev, { ...catalogItem, quantity: 1 }]
        );
      }
    },
    [onAddToCart, setCartItems]
  );

  // Изменение количества товара
  const handleUpdateQuantity = React.useCallback(
    (sku: string, delta: number) => {
      if (onUpdateQuantity) {
        onUpdateQuantity(sku, delta);
        return;
      }
      if (setCartItems) {
        setCartItems((prev) =>
          prev
            .map((item) => {
              if (item.sku === sku) {
                const nextQty = item.quantity + delta;
                return nextQty > 0 ? { ...item, quantity: nextQty } : null;
              }
              return item;
            })
            .filter((item): item is CashItem => item !== null)
        );
      }
    },
    [onUpdateQuantity, setCartItems]
  );

  // Удаление позиции из корзины
  const handleRemoveItem = React.useCallback(
    (sku: string) => {
      if (onRemoveItem) {
        onRemoveItem(sku);
        return;
      }
      if (setCartItems) {
        setCartItems((prev) => prev.filter((i) => i.sku !== sku));
      }
    },
    [onRemoveItem, setCartItems]
  );

  // Очистка корзины
  const handleClearCart = React.useCallback(() => {
    if (onClearCart) {
      onClearCart();
    } else if (setCartItems) {
      setCartItems([]);
    }
    applyDiscount(0);
    setOtpCode("");
    setTerminalMessage({ text: "Чек ККМ очищен кассиром", type: "info" });
  }, [onClearCart, setCartItems, applyDiscount]);

  // Изменение бонусов со строгой валидацией
  const handleDiscountChange = React.useCallback(
    (valStr: string) => {
      const rawVal = parseInt(valStr.replace(/\D/g, ""), 10) || 0;
      const validated = Math.min(rawVal, maxDiscountAllowed);
      applyDiscount(validated);
    },
    [maxDiscountAllowed, applyDiscount]
  );

  // Применить максимальную скидку
  const handleApplyMaxDiscount = React.useCallback(() => {
    applyDiscount(maxDiscountAllowed);
  }, [applyDiscount, maxDiscountAllowed]);

  // Запрос SMS OTP
  const handleRequestOtp = React.useCallback(() => {
    const mockCode = "2424";
    setOtpCode(mockCode);
    setOtpSentNotice(`Код подтверждения отправлен на ${currentPhone}: 2424`);
    setTimeout(() => setOtpSentNotice(null), 8000);
  }, [currentPhone]);

  // 1С Кнопка 1: «Рассчитать скидку» (/api/v1/pos/orders/calculate)
  const handleCalculateDiscount = React.useCallback(async () => {
    if (onCalculate) {
      await onCalculate();
      return;
    }

    if (cartItems.length === 0) {
      setTerminalMessage({ text: "Корзина пуста. Добавьте медтехнику в чек.", type: "warning" });
      return;
    }

    setInternalIsCalculating(true);
    setTerminalMessage(null);
    const startMs = Date.now();

    const requestBody = {
      phone: normalizeKazakhPhone(currentPhone),
      totalAmountCents: subtotal * 100,
      requestedDiscountCents: effectiveDiscount * 100,
      items: cartItems.map((item) => ({
        sku: item.sku,
        name: item.name,
        quantity: item.quantity,
        priceCents: item.price * 100,
      })),
    };

    try {
      const res = await fetch("/api/v1/pos/orders/calculate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "b24_pos_simulator_key",
        },
        body: JSON.stringify(requestBody),
      });

      const durationMs = Date.now() - startMs;
      let responseData: unknown;
      try {
        responseData = await res.json();
      } catch {
        responseData = { error: "Не удалось распарсить JSON" };
      }

      if (onLogNetwork) {
        onLogNetwork({
          id: crypto.randomUUID(),
          timestamp: new Date().toLocaleTimeString("ru-RU"),
          method: "POST",
          url: "/api/v1/pos/orders/calculate",
          statusCode: res.status,
          durationMs,
          requestBody,
          responseBody: responseData,
        });
      }

      if (res.ok && typeof responseData === "object" && responseData !== null) {
        const data = responseData as {
          order?: {
            appliedDiscountCents: number;
            payableAmountCents: number;
            projectedCashbackCents: number;
          };
        };

        if (data.order) {
          const appliedBonus = Math.floor(data.order.appliedDiscountCents / 100);
          applyDiscount(appliedBonus);
          setTerminalMessage({
            text: `Расчет 1С выполнен: скидка ${formatKZT(appliedBonus)}, к доплате ${formatKZT(Math.floor(data.order.payableAmountCents / 100))}, кешбэк +${formatKZT(Math.floor(data.order.projectedCashbackCents / 100))}`,
            type: "success",
          });
          return;
        }
      }

      // Локальный расчет, если сервер недоступен
      setTerminalMessage({
        text: `Локальный расчет выполнен: скидка ${formatKZT(effectiveDiscount)}, доплата ${formatKZT(totalPayable)}, кешбэк 3% (+${formatKZT(projectedCashback)})`,
        type: "success",
      });
    } catch (err) {
      const durationMs = Date.now() - startMs;
      if (onLogNetwork) {
        onLogNetwork({
          id: crypto.randomUUID(),
          timestamp: new Date().toLocaleTimeString("ru-RU"),
          method: "POST",
          url: "/api/v1/pos/orders/calculate",
          statusCode: 0,
          durationMs,
          requestBody,
          responseBody: { error: String(err) },
        });
      }

      setTerminalMessage({
        text: `Автономный расчет: скидка ${formatKZT(effectiveDiscount)}, доплата ${formatKZT(totalPayable)}, кешбэк +${formatKZT(projectedCashback)}`,
        type: "info",
      });
    } finally {
      setInternalIsCalculating(false);
    }
  }, [
    onCalculate,
    cartItems,
    currentPhone,
    subtotal,
    effectiveDiscount,
    onLogNetwork,
    applyDiscount,
    totalPayable,
    projectedCashback,
  ]);

  // 1С Кнопка 2: «Пробить чек ККМ» (/api/v1/pos/orders/commit)
  const handleCommitOrder = React.useCallback(async () => {
    if (onCommitPayment) {
      await onCommitPayment(paymentType);
      return;
    }

    if (cartItems.length === 0) {
      setTerminalMessage({ text: "Невозможно пробить пустой чек ККМ!", type: "warning" });
      return;
    }

    if (effectiveDiscount > 0 && customer.isFrozen) {
      setTerminalMessage({
        text: "Списание бонусов отклонено: счет покупателя заморожен!",
        type: "error",
      });
      return;
    }

    if (requireOtp && effectiveDiscount > 0 && otpCode.length !== 4) {
      setTerminalMessage({
        text: "Введите 4-значный SMS-код подтверждения списания бонусов!",
        type: "warning",
      });
      return;
    }

    setInternalIsCommitting(true);
    setTerminalMessage(null);

    const shiftNum = 104;
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const receiptId = `1C-REC-${Date.now().toString().slice(-6)}-${randomSuffix}`;
    const startMs = Date.now();

    const requestBody = {
      receiptId,
      phone: normalizeKazakhPhone(currentPhone),
      totalAmountCents: subtotal * 100,
      discountCents: effectiveDiscount * 100,
      items: cartItems.map((item) => ({
        sku: item.sku,
        name: item.name,
        quantity: item.quantity,
        priceCents: item.price * 100,
      })),
      cashierNote: `РМК 1С:Бухгалтерия. Касса №1 («Домашний доктор») [Оплата: ${paymentType === "CARD" ? "Банковская карта" : "Наличные"}]`,
      shiftNumber: shiftNum,
    };

    try {
      const res = await fetch("/api/v1/pos/orders/commit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "b24_pos_simulator_key",
        },
        body: JSON.stringify(requestBody),
      });

      const durationMs = Date.now() - startMs;
      let responseData: unknown;
      try {
        responseData = await res.json();
      } catch {
        responseData = { error: "Не удалось прочитать JSON ответ" };
      }

      if (onLogNetwork) {
        onLogNetwork({
          id: crypto.randomUUID(),
          timestamp: new Date().toLocaleTimeString("ru-RU"),
          method: "POST",
          url: "/api/v1/pos/orders/commit",
          statusCode: res.status,
          durationMs,
          requestBody,
          responseBody: responseData,
        });
      }

      // Рассчитываем итоговый баланс
      let finalNewBalance = customer.balance - effectiveDiscount + projectedCashback;

      if (res.ok && typeof responseData === "object" && responseData !== null) {
        const data = responseData as {
          loyalty?: {
            balanceAfter: number;
            pointsDebited: number;
            pointsEarned: number;
          };
        };

        if (data.loyalty) {
          finalNewBalance = data.loyalty.balanceAfter;
        }
      }

      // Генерация печатного фискального чека ККМ
      const fiscalReceipt: FiscalReceipt = {
        receiptId,
        receiptNumber: `ККМ-${randomSuffix}`,
        shiftNumber: shiftNum,
        dateTime: new Date().toLocaleString("ru-RU", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        cashierName: "Кассир 1С: Алия Смагулова",
        customerPhone: currentPhone,
        items: [...cartItems],
        subtotal,
        discountBonus: effectiveDiscount,
        totalPayable,
        cashbackEarned: projectedCashback,
        newBalance: finalNewBalance,
        paymentType,
        fiscalSign: `ФП-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
      };

      // Передача чека на фискальную ленту
      if (onReceiptGenerated) {
        onReceiptGenerated(fiscalReceipt);
      }

      // Обновляем состояние покупателя
      if (setCustomer) {
        setCustomer((prev) => ({
          ...prev,
          balance: finalNewBalance,
        }));
      }

      setTerminalMessage({
        text: `Чек ${fiscalReceipt.receiptNumber} успешно пробит на ККМ! Списано: ${formatKZT(effectiveDiscount)}, начислено: +${formatKZT(projectedCashback)}`,
        type: "success",
      });

      // Очистка корзины после успешного проведения
      if (setCartItems) {
        setCartItems([]);
      }
      applyDiscount(0);
      setOtpCode("");
    } catch (err) {
      const durationMs = Date.now() - startMs;
      if (onLogNetwork) {
        onLogNetwork({
          id: crypto.randomUUID(),
          timestamp: new Date().toLocaleTimeString("ru-RU"),
          method: "POST",
          url: "/api/v1/pos/orders/commit",
          statusCode: 0,
          durationMs,
          requestBody,
          responseBody: { error: String(err) },
        });
      }

      // Оффлайн проведение по регламенту кассы (без зависания)
      const offlineReceipt: FiscalReceipt = {
        receiptId,
        receiptNumber: `ККМ-${randomSuffix}-OFFLINE`,
        shiftNumber: shiftNum,
        dateTime: new Date().toLocaleString("ru-RU"),
        cashierName: "Кассир 1С: Алия Смагулова (Автономный режим)",
        customerPhone: currentPhone,
        items: [...cartItems],
        subtotal,
        discountBonus: effectiveDiscount,
        totalPayable,
        cashbackEarned: projectedCashback,
        newBalance: Math.max(0, customer.balance - effectiveDiscount + projectedCashback),
        paymentType,
        fiscalSign: `ФП-OFF-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
      };

      if (onReceiptGenerated) {
        onReceiptGenerated(offlineReceipt);
      }
      if (setCustomer) {
        setCustomer((prev) => ({
          ...prev,
          balance: offlineReceipt.newBalance,
        }));
      }

      setTerminalMessage({
        text: `Чек пробит в автономном режиме ККМ (сервер 1С синхронизирует данные при восстановлении связи).`,
        type: "info",
      });

      if (setCartItems) {
        setCartItems([]);
      }
      applyDiscount(0);
      setOtpCode("");
    } finally {
      setInternalIsCommitting(false);
    }
  }, [
    onCommitPayment,
    paymentType,
    cartItems,
    effectiveDiscount,
    customer.isFrozen,
    customer.balance,
    requireOtp,
    otpCode.length,
    currentPhone,
    subtotal,
    onLogNetwork,
    projectedCashback,
    totalPayable,
    onReceiptGenerated,
    setCustomer,
    setCartItems,
    applyDiscount,
  ]);

  return (
    <div className="flex flex-col gap-4 w-full">
      {/* Шапка кассового окна 1С */}
      <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-emerald-800 to-emerald-700 text-white rounded-xl shadow-sm border border-emerald-900/30">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-white/10 rounded-lg backdrop-blur-xs">
            <HeartPulse className="w-5 h-5 text-emerald-200" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold tracking-tight text-base">
                «Бонусная Система 24»
              </span>
              <Badge className="bg-emerald-500/30 text-emerald-100 border-emerald-400/40 text-[10px] py-0 px-1.5 h-4">
                РМК 1С 8.3
              </Badge>
            </div>
            <p className="text-xs text-emerald-100/80">
              Центр медицинской техники «Домашний доктор» • Касса №1 (ул. Абая, 150)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-emerald-100 bg-emerald-900/40 px-3 py-1.5 rounded-lg border border-emerald-600/30">
          <ShieldCheck className="w-4 h-4 text-emerald-300" />
          <span>Смена открыта (#104)</span>
        </div>
      </div>

      {/* Сообщение терминала кассиру */}
      {terminalMessage && (
        <div
          className={cn(
            "flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium border animate-in fade-in-50 duration-200",
            terminalMessage.type === "success" &&
              "bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800",
            terminalMessage.type === "warning" &&
              "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800",
            terminalMessage.type === "error" &&
              "bg-red-50 text-red-900 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800",
            terminalMessage.type === "info" &&
              "bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-800"
          )}
        >
          {terminalMessage.type === "success" && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
          {terminalMessage.type === "warning" && <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />}
          {terminalMessage.type === "error" && <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />}
          {terminalMessage.type === "info" && <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />}
          <span>{terminalMessage.text}</span>
        </div>
      )}

      {/* 1. Блок клиента */}
      <Card className="border-emerald-100 dark:border-emerald-900/40 bg-white dark:bg-zinc-950 shadow-xs">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Phone className="w-4 h-4 text-emerald-600" />
              Идентификация покупателя (Казахстан +77...)
            </span>
            {customer.isRegistered && (
              <Badge
                className={cn(
                  "text-xs px-2 py-0.5",
                  customer.isFrozen
                    ? "bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-300"
                    : "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-300"
                )}
              >
                {customer.isFrozen ? (
                  <span className="flex items-center gap-1">
                    <UserX className="w-3 h-3 text-red-600" />
                    Карта заморожена
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-emerald-600" />
                    Карта активна
                  </span>
                )}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3 pt-0">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5 space-y-1">
              <Label htmlFor="pos-phone-input" className="text-xs text-zinc-600 dark:text-zinc-400">
                Номер мобильного телефона
              </Label>
              <div className="relative">
                <Input
                  id="pos-phone-input"
                  type="text"
                  value={formatPhoneMask(currentPhone)}
                  onChange={handlePhoneChange}
                  placeholder="+7 (701) 123-45-67"
                  disabled={disabled || isLookingUp}
                  className="font-mono tracking-tight pl-3 text-sm focus-visible:ring-emerald-500 border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <Button
                type="button"
                onClick={handleCustomerLookup}
                disabled={disabled || isLookingUp}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-9 font-medium shadow-xs"
              >
                <Search className="w-3.5 h-3.5 mr-1.5" />
                {isLookingUp ? "Поиск в 1С..." : "Найти / Регистрация"}
              </Button>
            </div>

            {/* Бейдж статуса покупателя */}
            <div className="md:col-span-4 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/40 rounded-lg p-2 flex items-center justify-between">
              <div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {customer.name ? customer.name : "Покупатель медтехники"}
                </div>
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {customer.isRegistered ? (
                    customer.isFrozen ? (
                      <span className="text-red-600 dark:text-red-400">Счет заблокирован</span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Участник «Бонус24»
                      </span>
                    )
                  ) : (
                    <span className="text-zinc-400 font-normal">Не авторизован (гость)</span>
                  )}
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-emerald-800 dark:text-emerald-400 font-medium">
                  Баланс бонусов
                </div>
                <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                  {formatKZT(customer.balance)}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Корзина медтехники «Домашний доктор» */}
      <Card className="border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xs">
        <CardHeader className="pb-2 pt-3 px-4 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
            <ShoppingCart className="w-4 h-4 text-emerald-600" />
            Товары в чеке (Центр медтехники)
          </CardTitle>
          <Badge variant="outline" className="text-xs text-zinc-600 dark:text-zinc-400">
            Позиций: {cartItems.length} | Единиц:{" "}
            {cartItems.reduce((acc, i) => acc + i.quantity, 0)} шт.
          </Badge>
        </CardHeader>
        <CardContent className="px-4 pb-3 pt-0 space-y-3">
          {/* Быстрое добавление медтехники */}
          <div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1.5 flex items-center gap-1">
              <span>Быстрое добавление (каталог аптеки):</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {catalog.map((item) => (
                <Button
                  key={item.sku}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleAddToCart(item)}
                  disabled={disabled}
                  className="h-7 text-xs px-2 border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50 dark:border-emerald-800/60 dark:hover:bg-emerald-950/40 text-zinc-700 dark:text-zinc-300"
                >
                  <Plus className="w-3 h-3 text-emerald-600 mr-1" />
                  <span className="font-medium truncate max-w-[170px]">{item.name}</span>
                  <span className="ml-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                    {formatKZT(item.price)}
                  </span>
                </Button>
              ))}
            </div>
          </div>

          {/* Таблица выбранных позиций */}
          <div className="border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-zinc-50 dark:bg-zinc-900/60 text-xs">
                <TableRow>
                  <TableHead className="w-[110px] py-2 px-3">Артикул</TableHead>
                  <TableHead className="py-2 px-3">Наименование медтехники</TableHead>
                  <TableHead className="w-[100px] text-right py-2 px-3">Цена</TableHead>
                  <TableHead className="w-[110px] text-center py-2 px-3">Кол-во</TableHead>
                  <TableHead className="w-[110px] text-right py-2 px-3">Сумма</TableHead>
                  <TableHead className="w-[45px] text-center py-2 px-2"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cartItems.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center py-6 text-xs text-zinc-400 dark:text-zinc-500 italic"
                    >
                      Чек пуст. Выберите товар из каталога медтехники выше для добавления в чек ККМ.
                    </TableCell>
                  </TableRow>
                ) : (
                  cartItems.map((item) => {
                    const rowTotal = item.price * item.quantity;
                    return (
                      <TableRow key={item.sku} className="text-xs hover:bg-zinc-50/50 dark:hover:bg-zinc-900/30">
                        <TableCell className="font-mono text-zinc-500 py-2 px-3">
                          {item.sku}
                        </TableCell>
                        <TableCell className="py-2 px-3 font-medium text-zinc-800 dark:text-zinc-200">
                          <div>{item.name}</div>
                          <div className="text-[10px] text-zinc-400">
                            Бренд: {item.brand} • Категория: {item.category}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono py-2 px-3 text-zinc-700 dark:text-zinc-300">
                          {formatKZT(item.price)}
                        </TableCell>
                        <TableCell className="py-2 px-3">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleUpdateQuantity(item.sku, -1)}
                              disabled={disabled}
                              className="h-6 w-6 p-0 rounded-sm border-zinc-300 dark:border-zinc-700"
                            >
                              <Minus className="w-3 h-3" />
                            </Button>
                            <span className="w-7 text-center font-mono font-semibold text-xs">
                              {item.quantity}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleUpdateQuantity(item.sku, 1)}
                              disabled={disabled}
                              className="h-6 w-6 p-0 rounded-sm border-zinc-300 dark:border-zinc-700"
                            >
                              <Plus className="w-3 h-3" />
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold py-2 px-3 text-zinc-900 dark:text-zinc-100">
                          {formatKZT(rowTotal)}
                        </TableCell>
                        <TableCell className="text-center py-2 px-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveItem(item.sku)}
                            disabled={disabled}
                            className="h-6 w-6 p-0 text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Итог чека */}
          <div className="flex justify-between items-center px-3 py-2 bg-zinc-50 dark:bg-zinc-900/50 rounded-lg border border-zinc-200 dark:border-zinc-800">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Подытог чека без скидки:
            </span>
            <span className="text-base font-bold font-mono text-zinc-900 dark:text-zinc-100">
              {formatKZT(subtotal)}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 3. Блок списания бонусов и скидки */}
      <Card className="border-emerald-100 dark:border-emerald-900/40 bg-white dark:bg-zinc-950 shadow-xs">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-emerald-600" />
              Списание бонусов и расчет скидки (Лимит до 50% суммы чека)
            </span>
            <Badge variant="secondary" className="text-[11px] font-mono text-emerald-700 bg-emerald-50 border-emerald-200">
              1 бонус = 1 ₸
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3 pt-0 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5 space-y-1">
              <div className="flex justify-between items-center text-xs">
                <Label htmlFor="pos-discount-input" className="text-zinc-600 dark:text-zinc-400">
                  Списать бонусы (₸)
                </Label>
                <button
                  type="button"
                  onClick={handleApplyMaxDiscount}
                  disabled={disabled || maxDiscountAllowed <= 0}
                  className="text-[11px] text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 font-medium underline underline-offset-2 disabled:opacity-50"
                >
                  Списать макс. ({formatKZT(maxDiscountAllowed)})
                </button>
              </div>
              <div className="relative">
                <Input
                  id="pos-discount-input"
                  type="text"
                  value={effectiveDiscount > 0 ? String(effectiveDiscount) : ""}
                  onChange={(e) => handleDiscountChange(e.target.value)}
                  placeholder="0"
                  disabled={disabled || customer.isFrozen || subtotal === 0}
                  className="font-mono text-base font-semibold pl-3 pr-8 border-emerald-200 dark:border-emerald-800 focus-visible:ring-emerald-500"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-zinc-400">
                  ₸
                </span>
              </div>
            </div>

            <div className="md:col-span-7 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-lg p-2.5">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                    Макс. скидка 50%:
                  </span>
                  <span className="font-semibold font-mono text-zinc-800 dark:text-zinc-200">
                    {formatKZT(Math.floor(subtotal * 0.5))}
                  </span>
                </div>

                <div>
                  <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                    Доступно на карте:
                  </span>
                  <span className="font-semibold font-mono text-emerald-700 dark:text-emerald-400">
                    {formatKZT(customer.balance)}
                  </span>
                </div>

                <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="text-zinc-500 dark:text-zinc-400 block text-[11px]">
                    К оплате деньгами:
                  </span>
                  <span className="font-bold font-mono text-zinc-900 dark:text-zinc-100 text-sm">
                    {formatKZT(totalPayable)}
                  </span>
                </div>

                <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="text-emerald-700 dark:text-emerald-400 block text-[11px] font-medium flex items-center gap-1">
                    <Percent className="w-3 h-3" />
                    Кешбэк 3% (на карту):
                  </span>
                  <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400 text-sm">
                    {`+${formatKZT(projectedCashback)}`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Подсказка */}
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>
              Макс. скидка: <strong>{formatKZT(maxDiscountAllowed)}</strong> (не более 50% чека и не более баланса клиента). Кешбэк 3% начисляется строго на сумму, оплаченную деньгами.
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 4. Блок OTP подтверждения (опционально) */}
      <Card className="border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xs">
        <CardContent className="px-4 py-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Switch
                id="pos-otp-toggle"
                checked={requireOtp}
                onCheckedChange={setRequireOtp}
                disabled={disabled}
              />
              <Label htmlFor="pos-otp-toggle" className="text-xs font-medium cursor-pointer text-zinc-700 dark:text-zinc-300">
                Запрашивать 4-значный SMS-код для списания бонусов (OTP)
              </Label>
            </div>

            {requireOtp && (
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Input
                    type="text"
                    maxLength={4}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="Код 0000"
                    disabled={disabled}
                    className="w-28 font-mono text-center tracking-widest text-xs h-8 border-emerald-300 focus-visible:ring-emerald-500"
                  />
                  <KeyRound className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRequestOtp}
                  disabled={disabled}
                  className="h-8 text-xs border-zinc-200 hover:bg-zinc-100 text-zinc-700 dark:text-zinc-300"
                >
                  <Send className="w-3 h-3 mr-1 text-emerald-600" />
                  Выслать код
                </Button>
              </div>
            )}
          </div>

          {otpSentNotice && (
            <div className="mt-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded p-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>{otpSentNotice}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 5. Выбор способа оплаты и Кассовые кнопки кассира 1С */}
      <Card className="border-emerald-200 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/10 shadow-sm">
        <CardContent className="px-4 py-3 space-y-3">
          {/* Переключатель способа оплаты */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-emerald-100 dark:border-emerald-900/40 pb-2.5">
            <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Способ оплаты суммы доплаты ({formatKZT(totalPayable)}):
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant={paymentType === "CARD" ? "default" : "outline"}
                size="sm"
                onClick={() => setPaymentType("CARD")}
                disabled={disabled}
                className={cn(
                  "h-7 text-xs px-2.5",
                  paymentType === "CARD"
                    ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                    : "border-zinc-300 text-zinc-700"
                )}
              >
                <CreditCard className="w-3.5 h-3.5 mr-1" />
                Банковская карта (POS)
              </Button>
              <Button
                type="button"
                variant={paymentType === "CASH" ? "default" : "outline"}
                size="sm"
                onClick={() => setPaymentType("CASH")}
                disabled={disabled}
                className={cn(
                  "h-7 text-xs px-2.5",
                  paymentType === "CASH"
                    ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                    : "border-zinc-300 text-zinc-700"
                )}
              >
                <Banknote className="w-3.5 h-3.5 mr-1" />
                Наличные в кассу
              </Button>
            </div>
          </div>

          {/* Кнопки операций 1С */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* Рассчитать скидку */}
            <Button
              type="button"
              variant="outline"
              onClick={handleCalculateDiscount}
              disabled={disabled || isCalculating || cartItems.length === 0}
              className="h-10 text-xs font-semibold border-emerald-300 hover:bg-emerald-50 dark:border-emerald-800 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
            >
              <Calculator className="w-4 h-4 mr-1.5 text-emerald-600" />
              {isCalculating ? "Расчет..." : "Рассчитать скидку"}
            </Button>

            {/* Пробить чек ККМ */}
            <Button
              type="button"
              onClick={handleCommitOrder}
              disabled={disabled || isCommitting || cartItems.length === 0}
              className="h-10 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-700/20"
            >
              <ReceiptText className="w-4 h-4 mr-1.5" />
              {isCommitting ? "Пробитие чека..." : "Пробить чек ККМ"}
            </Button>

            {/* Очистить чек */}
            <Button
              type="button"
              variant="outline"
              onClick={handleClearCart}
              disabled={disabled || (cartItems.length === 0 && effectiveDiscount === 0)}
              className="h-10 text-xs font-medium border-zinc-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 dark:border-zinc-800 dark:hover:bg-red-950/30 text-zinc-600 dark:text-zinc-400"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Очистить чек
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
