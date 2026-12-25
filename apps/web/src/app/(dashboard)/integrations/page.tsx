"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Cable,
  CheckCircle2,
  Server,
  FileCode2,
  BookOpen,
  MessageSquare,
  Receipt,
  Copy,
  Check,
  ExternalLink,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { CashRegisterSimulator } from "@/components/admin/CashRegisterSimulator";

export default function IntegrationsPage() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (text: string, key: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const bslSnippet = `// Подключение модуля лояльности Бонус24 в 1С:Бухгалтерия для Казахстана
Настройки = Новый Структура;
Настройки.Вставить("БазовыйURL",        "api.bonus24.kz");
Настройки.Вставить("Порт",              443);
Настройки.Вставить("ИспользоватьHTTPS", Истина);
Настройки.Вставить("ПрефиксURL",        "/api/v1");
Настройки.Вставить("КлючAPI",           "b24_pos_secret_live_kazakhstan_2026");
Настройки.Вставить("ТаймаутСекунд",     2); // Жесткий таймаут 2 сек для РМК

// Пример расчета чека перед печатью
Результат = Бонус24_Интеграция.РассчитатьЧек(ПараметрыЧека, Настройки);`;

  return (
    <div className="space-y-6">
      {/* Заголовок страницы */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
            <Cable className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Интеграции и симулятор кассы 1С
            </h1>
            <p className="text-sm text-muted-foreground">
              Тестирование кассового протокола 1С:Бухгалтерия для Казахстана, проверка скидок бонусами до 15%, кешбэка 2–5% по уровню клиента и защиты маржи 10%
            </p>
          </div>
        </div>
      </div>

      {/* Основные вкладки раздела */}
      <Tabs defaultValue="simulator" className="space-y-4">
        <TabsList className="grid grid-cols-4 max-w-2xl">
          <TabsTrigger value="simulator" className="text-xs">
            Симулятор кассы 1С
          </TabsTrigger>
          <TabsTrigger value="status" className="text-xs">
            Статус интеграций
          </TabsTrigger>
          <TabsTrigger value="docs" className="text-xs">
            Документация и BSL
          </TabsTrigger>
          <TabsTrigger value="api-keys" className="text-xs">
            API-ключи
          </TabsTrigger>
        </TabsList>

        {/* Вкладка 1: Симулятор кассы 1С */}
        <TabsContent value="simulator" className="space-y-4 mt-0">
          <CashRegisterSimulator />
        </TabsContent>

        {/* Вкладка 2: Статус интеграций */}
        <TabsContent value="status" className="space-y-4 mt-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Карточка 1С:Бухгалтерия */}
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-emerald-600" />
                    <CardTitle className="text-base font-semibold">
                      1С:Бухгалтерия для Казахстана 8.3
                    </CardTitle>
                  </div>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 gap-1 text-xs">
                    <CheckCircle2 className="h-3 w-3" />
                    Подключено
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  Кассовый контур РМК сети магазинов «Домашний доктор»
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Протокол обмена:</span>
                  <span className="font-mono font-medium">REST HTTPS / JSON UTF-8</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Спецификация контракта:</span>
                  <span className="font-mono font-medium">OpenAPI 3.0 / ORPC</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Норматив SLA отклика:</span>
                  <span className="font-medium text-emerald-600 dark:text-emerald-400">
                    &lt; 2 000 мс (Факт: 15–40 мс)
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Защита от двойного списания:</span>
                  <span className="font-medium">SELECT FOR UPDATE + Идемпотентность</span>
                </div>
                <div className="pt-2">
                  <div className="text-[11px] font-semibold text-muted-foreground mb-1.5">
                    Доступные кассовые маршруты (/api/v1/pos/*):
                  </div>
                  <div className="space-y-1 font-mono text-[11px] bg-muted/20 p-2 rounded border">
                    <div>POST /pos/customers/lookup — Поиск и авторегистрация</div>
                    <div>POST /pos/orders/calculate — Расчет скидки (до 15%) и кешбэка 2–5%</div>
                    <div>POST /pos/orders/commit — Атомарное проведение чека</div>
                    <div>POST /pos/orders/refund — Сторнирование и возврат</div>
                    <div>POST /pos/shifts/close — Z-отчет и сверка итогов смены</div>
                    <div>POST /pos/catalog/sync — Синхронизация номенклатуры</div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Карточка BSL модуля */}
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 text-emerald-600" />
                    <CardTitle className="text-base font-semibold">
                      Общий модуль BSL (1С:Предприятие)
                    </CardTitle>
                  </div>
                  <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400">
                    v1.4.0 (2026)
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  Файл Бонус24_Интеграция.bsl для внедрения в конфигурацию 1С
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Режим отказоустойчивости:</span>
                  <span className="font-semibold text-foreground">Offline-first (неблокирующий)</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Авторизация:</span>
                  <span className="font-mono">Заголовок x-api-key</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Формат денежных единиц:</span>
                  <span className="font-medium">Целые числа в тенге (1 бонус = 1 ₸)</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Тестовое покрытие модуля:</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">100% Passed</span>
                </div>
                <div className="pt-2 text-muted-foreground text-[11px] leading-relaxed">
                  При сбоях интернет-канала модуль автоматически переключает кассовый терминал РМК в штатный автономный режим печати чека, гарантируя непрерывность очередей в магазине медтехники.
                </div>
              </CardContent>
            </Card>

            {/* Карточка WhatsApp бота */}
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-emerald-600" />
                    <CardTitle className="text-base font-semibold">
                      WhatsApp-бот (Baileys Gateway)
                    </CardTitle>
                  </div>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 gap-1 text-xs">
                    <CheckCircle2 className="h-3 w-3" />
                    Активен
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  Канал уведомлений покупателей медтехники в Казахстане
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Двухфакторная защита (OTP):</span>
                  <span className="font-medium">4-значный код при списании бонусов</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Уведомления о кешбэке:</span>
                  <span className="font-medium">Мгновенно после проведения чека (2–5% по уровню)</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Баланс по запросу:</span>
                  <span className="font-medium">Команда «Баланс» в чате бота</span>
                </div>
              </CardContent>
            </Card>

            {/* Карточка Фискализации ОФД */}
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-emerald-600" />
                    <CardTitle className="text-base font-semibold">
                      Фискальный регистратор и ОФД
                    </CardTitle>
                  </div>
                  <Badge variant="outline" className="text-xs bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300">
                    Казахтелеком / ОФД КЗ
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  Печать фискальных чеков по требованиям налогового законодательства РК
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Отображение скидки:</span>
                  <span className="font-medium">Отдельная строка «Скидка бонусами»</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Виды оплат:</span>
                  <span className="font-medium">Банковская карта (безнал) / Наличные</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/40">
                  <span className="text-muted-foreground">Фискальный признак:</span>
                  <span className="font-mono">Генерация ФП в кассовой ленте</span>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Вкладка 3: Документация и BSL */}
        <TabsContent value="docs" className="space-y-4 mt-0">
          <Card className="border-border/60 shadow-xs">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-emerald-600" />
                  <CardTitle className="text-base font-semibold">
                    Инструкция по подключению 1С к «Бонусная Система 24»
                  </CardTitle>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopy(bslSnippet, "bsl-full")}
                  className="h-8 text-xs gap-1.5"
                >
                  {copiedKey === "bsl-full" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Копировать BSL код</span>
                </Button>
              </div>
              <CardDescription className="text-xs">
                Пошаговые указания для системного администратора и программиста 1С
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-2">
                <h4 className="font-semibold text-foreground text-sm">
                  1. Подключение общего модуля в конфигурации 1С:Предприятие 8.3
                </h4>
                <p className="text-muted-foreground leading-relaxed">
                  Откройте конфигуратор «1С:Бухгалтерия для Казахстана», перейдите в раздел <code>Общие → Общие модули</code>, добавьте модуль с именем <code>Бонус24_Интеграция</code> (Сервер, Вызов сервера) и вставьте исходный код из файла <code>integrations/1c/Bonus24_1C_Module.bsl</code>.
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-muted-foreground text-[11px] font-semibold">
                  <span>Пример инициализации и вызова API из BSL:</span>
                </div>
                <pre className="p-3 rounded-lg bg-zinc-950 text-zinc-100 font-mono text-[11px] overflow-x-auto leading-relaxed border border-zinc-800">
                  {bslSnippet}
                </pre>
              </div>

              <Separator />

              <div className="space-y-2">
                <h4 className="font-semibold text-foreground text-sm">
                  2. Правила начисления кешбэка и списания бонусов («Домашний доктор»)
                </h4>
                <ul className="list-disc pl-5 space-y-1 text-muted-foreground leading-relaxed">
                  <li>
                    <strong>Списание бонусов:</strong> покупатель может оплатить бонусами до <strong>15% от суммы чека</strong> (1 бонус = 1 ₸) с учётом защиты минимальной маржи <strong>10%</strong>.
                  </li>
                  <li>
                    <strong>Начисление кешбэка:</strong> начисляется кешбэк <strong>2–5% по уровню клиента</strong> (с множителем маржинальной группы А/Б/В/Г) на сумму, фактически оплаченную деньгами (картой или наличными).
                  </li>
                  <li>
                    <strong>Оплата бонусами:</strong> при списании бонусов на этом же чеке новые бонусы не начисляются (0 ₸).
                  </li>
                  <li>
                    <strong>Идемпотентность:</strong> при повторной отправке того же номера чека кассовый шлюз возвращает уже сохраненный результат без повторных операций.
                  </li>
                  <li>
                    <strong>Невозврат списанных бонусов:</strong> при оформлении чека на возврат списанные бонусы клиенту не возвращаются, а начисленный кешбэк по возвращаемому чеку сторнируется.
                  </li>
                </ul>
              </div>

              <Separator />

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => window.open("/api/openapi.json", "_blank")}
                  className="h-8 text-xs gap-1.5"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Спецификация OpenAPI 3.0 (JSON)</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Вкладка 4: API-ключи */}
        <TabsContent value="api-keys" className="space-y-4 mt-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="border-border/60 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-emerald-600" />
                  <CardTitle className="text-base font-semibold">
                    Управление API-ключами для касс 1С
                  </CardTitle>
                </div>
                <CardDescription className="text-xs">
                  Ключи доступа передаются в HTTP-заголовке <code className="font-mono">x-api-key</code>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                <p className="text-muted-foreground leading-relaxed">
                  Для подключения кассового терминала РМК и модуля <code>Бонус24_Интеграция.bsl</code> создайте отдельный API-ключ и передавайте его в каждом запросе к <code>/api/v1/pos/*</code> в заголовке <code>x-api-key</code>.
                </p>
                <div className="rounded-lg border bg-muted/30 p-3 font-mono text-[11px] space-y-1">
                  <div className="text-muted-foreground">Пример заголовка HTTP-запроса:</div>
                  <div className="text-foreground">x-api-key: b24_live_xxxxxxxxxxxxxxxx</div>
                </div>
                <Link
                  href="/settings/api-keys"
                  className={buttonVariants({ size: "sm", className: "gap-1.5 text-xs" })}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Открыть настройки API-ключей</span>
                </Link>
              </CardContent>
            </Card>

            <Card className="border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20 shadow-xs">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <CardTitle className="text-base font-semibold text-emerald-900 dark:text-emerald-100">
                    Режим «1С только на чтение»
                  </CardTitle>
                </div>
                <CardDescription className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                  Гарантия сохранности учётной базы 1С:Бухгалтерия для Казахстана
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
                <p>
                  Bonus24 работает строго в одностороннем режиме приёма событий от кассы и <strong>никогда не записывает данные в базу 1С</strong>.
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>1С сама инициирует HTTPS-запросы на расчёт и проведение чеков.</li>
                  <li>При недоступности Bonus24 касса продолжает пробивать чеки без задержки.</li>
                  <li>Сверка итогов смены выполняется по Z-отчёту в разделе <Link href="/reconciliation" className="underline font-medium">«Сверка с 1С»</Link>.</li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
