"use client";

import React from "react";
import { Printer, CheckCircle, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FiscalReceipt } from "./types";

interface FiscalReceiptViewProps {
  receipt: FiscalReceipt | null;
  onPrint?: () => void;
}

export function FiscalReceiptView({
  receipt,
  onPrint,
}: FiscalReceiptViewProps) {
  const handlePrint = () => {
    if (onPrint) {
      onPrint();
    } else {
      window.print();
    }
  };

  return (
    <Card className="border-border/60 shadow-xs flex flex-col h-full">
      <CardHeader className="pb-3 pt-4 px-4 flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-emerald-600" />
          <CardTitle className="text-base font-semibold">
            Термопринтер фискального чека ККМ
          </CardTitle>
        </div>
        {receipt && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="h-8 text-xs gap-1.5"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Печать чека</span>
          </Button>
        )}
      </CardHeader>

      <CardContent className="px-4 pb-4 flex-1 flex flex-col">
        {!receipt ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-lg bg-muted/10 text-center min-h-[360px]">
            <div className="p-3 rounded-full bg-muted/40 mb-3 text-muted-foreground">
              <Printer className="h-8 w-8" />
            </div>
            <h4 className="text-sm font-semibold text-foreground mb-1">
              Чековый принтер в режиме ожидания
            </h4>
            <p className="text-xs text-muted-foreground max-w-[280px]">
              Добавьте товары медтехники в корзину терминала и нажмите «Оплатить», либо выберите готовый сценарий в пресетах.
            </p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-start overflow-y-auto">
            {/* Оформление ленты термопринтера */}
            <div className="w-full max-w-[340px] bg-amber-50/40 dark:bg-zinc-900 border-x-2 border-t-2 border-b-4 border-dashed border-zinc-300 dark:border-zinc-700 shadow-sm p-4 font-mono text-xs text-zinc-800 dark:text-zinc-200 space-y-2 select-text leading-relaxed">
              {/* Шапка организации */}
              <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-zinc-300 dark:border-zinc-700">
                <div className="font-bold text-sm tracking-wider uppercase">
                  ДОМАШНИЙ ДОКТОР
                </div>
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  Центр медицинской техники
                </div>
                <div className="text-[10px] text-zinc-500">
                  ТОО «Домашний Доктор КЗ»
                </div>
                <div className="text-[10px]">БИН: 180540023456</div>
                <div className="text-[10px]">г. Алматы, пр. Абая, 150</div>
              </div>

              {/* Данные документа */}
              <div className="space-y-0.5 text-[11px] pb-1 border-b border-dashed border-zinc-300 dark:border-zinc-700">
                <div className="flex justify-between font-bold">
                  <span>{receipt.isRefund ? "ЧЕК ВОЗВРАТА" : "ЧЕК ПРОДАЖИ"}</span>
                  <span>#{receipt.receiptNumber}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400 text-[10px]">
                  <span>Смена: №{receipt.shiftNumber}</span>
                  <span>Касса: KASSA-01</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400 text-[10px]">
                  <span>Кассир: {receipt.cashierName}</span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400 text-[10px]">
                  <span>Дата: {receipt.dateTime}</span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span>Клиент:</span>
                  <span className="font-semibold">{receipt.customerPhone}</span>
                </div>
                {receipt.isRefund && receipt.originalReceiptId && (
                  <div className="text-[10px] text-rose-600 dark:text-rose-400">
                    Возврат по чеку #{receipt.originalReceiptId}
                  </div>
                )}
              </div>

              {/* Товарные позиции */}
              <div className="space-y-1.5 py-1 text-[11px] border-b border-dashed border-zinc-300 dark:border-zinc-700">
                {receipt.items.map((item, idx) => (
                  <div key={`${item.sku}-${idx}`} className="space-y-0.5">
                    <div className="text-foreground font-medium truncate">
                      {idx + 1}. {item.name}
                    </div>
                    <div className="flex justify-between text-[10px] text-zinc-600 dark:text-zinc-400">
                      <span>
                        {item.quantity} шт × {item.price.toLocaleString("ru-RU")} ₸
                      </span>
                      <span className="font-semibold text-foreground">
                        {(item.quantity * item.price).toLocaleString("ru-RU")} ₸
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Итоги чека */}
              <div className="space-y-1 py-1 text-[11px] border-b border-dashed border-zinc-300 dark:border-zinc-700">
                <div className="flex justify-between">
                  <span>ПОДЫТОГ:</span>
                  <span>{receipt.subtotal.toLocaleString("ru-RU")} ₸</span>
                </div>
                {receipt.discountBonus > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                    <span>ОПЛАТА БОНУСАМИ:</span>
                    <span>-{receipt.discountBonus.toLocaleString("ru-RU")} ₸</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm pt-0.5">
                  <span>ИТОГО К ОПЛАТЕ:</span>
                  <span>{receipt.totalPayable.toLocaleString("ru-RU")} ₸</span>
                </div>
                <div className="flex justify-between text-[10px] text-zinc-600 dark:text-zinc-400">
                  <span>ВИД ОПЛАТЫ:</span>
                  <span>
                    {receipt.paymentType === "CARD" ? "БЕЗНАЛИЧНЫЙ (КАРТА)" : "НАЛИЧНЫЕ"}
                  </span>
                </div>
              </div>

              {/* Бонусная программа Домашний Доктор */}
              <div className="space-y-0.5 py-1 text-[10px] bg-emerald-50/60 dark:bg-emerald-950/40 p-1.5 rounded border border-emerald-200 dark:border-emerald-800">
                <div className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                  <span>БОНУСЫ «ДОМАШНИЙ ДОКТОР»</span>
                  <CheckCircle className="h-3 w-3" />
                </div>
                <div className="flex justify-between">
                  <span>Начислено кешбэка (3%):</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    +{receipt.cashbackEarned.toLocaleString("ru-RU")} ₸
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Остаток на балансе:</span>
                  <span className="font-bold font-mono">
                    {receipt.newBalance.toLocaleString("ru-RU")} ₸
                  </span>
                </div>
              </div>

              {/* Фискальный блок ОФД */}
              <div className="text-center text-[9px] text-zinc-500 pt-1 space-y-0.5">
                <div className="font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  ФИСКАЛЬНЫЙ ЧЕК
                </div>
                <div>ЗН ККМ: 010100452391 • РНМ: 300412895621</div>
                <div>ФП: {receipt.fiscalSign}</div>
                <div>ОФД: АО «Казахтелеком» (kofd.kz)</div>
                <div className="pt-2 font-sans text-[11px] text-zinc-700 dark:text-zinc-300 font-medium">
                  Спасибо за покупку в Домашнем Докторе!
                </div>
                <div className="text-[10px] text-zinc-500 font-sans">
                  Будьте здоровы!
                </div>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
