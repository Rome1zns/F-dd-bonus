# Отчёт о локализации OfferKit на русский язык (`ru`)

## 1. Итог

- **Статус**: Локализация **OfferKit** (веб-дашборд `apps/web`, транзакционные email-шаблоны, метаданные и манифест) на русский язык (`ru`) завершена на ветке `feat/ru-locale`, проверена полным набором сборок, тестов и изолированным Docker smoke-тестом.
- **Продуктовая принадлежность**: 100% самостоятельный бренд **OfferKit** (`EMAIL_FROM_NAME`: `OfferKit`, без каких-либо сторонних бренд-интеграций).
- **Язык по умолчанию (runtime)**: `"ru"` (`Русский`), с поддержкой переключения на `en`, `it`, `nl`, `ru` через cookie `generaltranslation.locale` и заголовок `Accept-Language`, и fallback на `"ru"` для неподдерживаемых локалей.
- **Собранный Docker-образ**: `offerkit-ru:20261112` (image ID `1d8ebd7bf60a`, размер `428MB`).
- **Статус продакшена**: **Переключён** на образ `offerkit-ru:20261112` (через `docker-compose.override.yml` для сервисов `web` и `worker`). Контейнеры `offerkit_web` и `offerkit_worker` запущены и отвечают по `https://offerkit.52-63-216-84.sslip.io` (`HTTP 200`, `<html lang="ru"`). Тег отката `offerkit-rollback:20261112` (`89feb9a978ae`) и бэкапы compose-файлов сохранены.

---

## 2. Изменённые файлы

Всего в диффе `main..feat/ru-locale` изменено **43 файла** (`1524 insertions(+), 136 deletions(-)`):

### Конфигурация i18n, словари и шрифты/метаданные
- `M` `apps/web/gt.config.json` — добавлена локаль `"ru"` в `locales` (`["en", "it", "nl", "ru"]`); `defaultLocale` оставлен `"en"` (требование `gt` CLI extractor и `translations.test.ts`).
- `M` `apps/web/src/lib/i18n.ts` — зарегистрирована локаль `{ code: "ru", label: "Русский" }`, fallback локали переключён на `"ru"`.
- `M` `apps/web/src/getLocale.ts` — runtime-резолвер локали из cookie / `Accept-Language` с fallback на `"ru"`.
- `M` `apps/web/src/loadTranslations.ts` — подключён импорт словаря `./i18n/ru.json`.
- `M` `apps/web/src/app/layout.tsx` — добавлен subset `"cyrillic"` для `Inter` и `JetBrains_Mono`, переведены метаданные `description` и `ogImage.alt` (с сохранением бренда `OfferKit`).
- `M` `apps/web/src/app/manifest.ts` — переведено поле `description` PWA-манифеста.
- `M` `apps/web/src/i18n/en.json` — обновлено `gt generate` до 757 ключей (добавлены новые ICU/UI-ключи из локализации enum, плюрализации, ошибок, валют и таймзон).
- `M` `apps/web/src/i18n/it.json` — синхронизированы 757 ключей и переведены новые ключи на итальянский.
- `M` `apps/web/src/i18n/nl.json` — синхронизированы 757 ключей и переведены новые ключи на нидерландский.
- `A` `apps/web/src/i18n/ru.json` — полный русский словарь на 757 ключей.

### Транзакционные письма
- `M` `apps/web/src/lib/email/locale.ts` — добавлен `"ru"` в `EMAIL_LOCALES`, `DEFAULT_EMAIL_LOCALE = "ru"`.
- `M` `apps/web/src/lib/email/templates.ts` — добавлены русские шаблоны `resetPasswordLinkCopy`, `accountCreatedCopy`, `passwordResetByAdminCopy` (под брендом `OfferKit`).
- `M` `packages/core/src/email/index.ts` — нормализован дефолтный отправитель `RESEND_FROM` до `"OfferKit <onboarding@resend.dev>"`.

### Локализация enum-статусов, ошибок, валют, таймзон, плюрализации и UI
- `A` `apps/web/src/lib/enum-labels.ts` — централизованные i18n-мапперы (`campaignTypeLabel`, `campaignStatusLabel`, `voucherTypeLabel`, `loyaltyReasonLabel`, `giftCardReasonLabel`, `orderStatusLabel`, `redemptionResultLabel`, `ruleAppliesToLabel`, `auditActorLabel`, `webhookStatusLabel`, `emailProviderLabel`, `failureReasonLabel`) с fallback на исходное значение.
- `M` `apps/web/src/lib/locale-options.ts` — добавлены валюты `KZT` (первой в списке) и `RUB`, таймзоны `Asia/Almaty`, `Asia/Aqtobe`, `Asia/Qyzylorda`, `Europe/Moscow` с `msg(...)`-лейблами.
- `M` `apps/web/src/lib/api-error-message.ts` — переведены коды ошибок (`insufficient_points`, `insufficient_loyalty_points`, `order_required`, `campaign_inactive`, `no_discount_effect`, `gift_balance_zero`, `validation_failed`, `validation_error`, `rule_error`, `not_found`, `conflict`, `internal` и др.) и серверные сообщения, включая подсказку `SCREAMING_SNAKE_CASE`.
- `M` `apps/web/src/components/dashboard/form-field-errors.tsx` — ICU-плюрализация ограничений длины (символы min/max) и локализация подсказки `SCREAMING_SNAKE_CASE`.
- `M` `apps/web/src/components/dashboard/campaign-form.tsx` — локализованные лейблы типов/статусов кампаний и декодирование валютных/таймзонных опций через `useMessages()`.
- `M` `apps/web/src/components/dashboard/voucher-form.tsx` — локализованные опции типов (`DISCOUNT`, `GIFT_CARD`).
- `M` `apps/web/src/components/dashboard/rule-form.tsx` — локализованные опции применимости правил (`voucher`, `promotion`, `earn`, `reward`).
- `M` `apps/web/src/components/ui/sidebar.tsx` — переведены `aria-label`, `title` и `<span className="sr-only">` для `Toggle sidebar` через `useGT()`.
- `M` `apps/web/src/app/(dashboard)/campaigns/page.tsx` — локализация типов/статусов кампаний.
- `M` `apps/web/src/app/(dashboard)/campaigns/[id]/page.tsx` — локализация типов/статусов кампании.
- `M` `apps/web/src/app/(dashboard)/customers/new/page.tsx` — локализованы плейсхолдеры (`ivan@example.com`, `+7 700 123 45 67`).
- `M` `apps/web/src/app/(dashboard)/insights/page.tsx` — локализация причин сбоев (`failureReasonLabel`).
- `M` `apps/web/src/app/(dashboard)/loyalty/page.tsx` — ICU-плюрализация дней срока сгорания баллов (`1 день / 2 дня / 5 дней`).
- `M` `apps/web/src/app/(dashboard)/loyalty/[id]/page.tsx` — локализованное форматирование множителя уровня (`Intl.NumberFormat(locale)` + `×`).
- `M` `apps/web/src/app/(dashboard)/loyalty/members/[id]/page.tsx` — ICU-плюрализация баланса и наград в баллах (`1 балл / 2 балла / 5 баллов`), уведомления о начислении и причины транзакций лояльности.
- `M` `apps/web/src/app/(dashboard)/orders/page.tsx` — локализация статусов заказов.
- `M` `apps/web/src/app/(dashboard)/orders/[id]/page.tsx` — локализация статусов заказа и результатов погашения.
- `M` `apps/web/src/app/(dashboard)/referrals/[id]/page.tsx` — ICU-плюрализация бонусных баллов реферальной программы.
- `M` `apps/web/src/app/(dashboard)/rules/page.tsx` — локализация поля применимости правил.
- `M` `apps/web/src/app/(dashboard)/settings/audit-log/page.tsx` — локализация акторов журнала аудита.
- `M` `apps/web/src/app/(dashboard)/settings/page.tsx` — декодирование локализованных валют/таймзон через `useMessages()` и отображение email-провайдера.
- `M` `apps/web/src/app/(dashboard)/vouchers/[code]/page.tsx` — локализация типов/причин подарочных карт и ваучеров.
- `M` `apps/web/src/app/(dashboard)/webhooks/[id]/page.tsx` — локализация статусов доставки вебхуков.

### Тесты (unit)
- `M` `apps/web/src/i18n/translations.test.ts` — проверка паритета всех 757 ключей во всех 4 локалях (`en`, `it`, `nl`, `ru`), обновлён `SAME_AS_ENGLISH` и извлечение переменных из ICU plural-строк.
- `A` `apps/web/src/lib/enum-labels.test.ts` — тесты всех 12 мапперов enum-статусов.
- `M` `apps/web/src/lib/api-error-message.test.ts` — тесты локализованных ошибок.
- `M` `apps/web/src/lib/email/locale.test.ts` — тесты `DEFAULT_EMAIL_LOCALE === "ru"` и разрешения email-локали.
- `M` `apps/web/src/lib/email/templates.test.ts` — тесты русских email-шаблонов и бренда `OfferKit`.
- `M` `apps/web/src/lib/i18n.test.ts` — тесты fallback на `"ru"` и поддерживаемых локалей.
- `M` `apps/web/src/lib/money.test.ts` — тесты для валют `KZT` и `RUB`.

---

## 3. Покрытие локализации

1. **Словари `gt-next`**: 757/757 ключей в `apps/web/src/i18n/ru.json`, полная синхронизация с `en.json`, `it.json`, `nl.json` в офлайн-режиме (`runtimeUrl: ""`, `cacheUrl: ""`).
2. **Русская плюрализация (ICU MessageFormat)**: настроена через `gt("{n, plural, one {...} few {...} many {...} other {...}}", { n })` для:
   - баллов лояльности (`1 балл / 2 балла / 5 баллов`) в карточке участника, выборе наград, тосте начисления и карточке реферальной программы;
   - дней срока действия баллов (`1 день / 2 дня / 5 дней`) в настройках программы лояльности;
   - ограничений количества символов (`1 символ / 2 символа / 5 символов`) в валидации форм.
3. **Enum-статусы в UI**: все видимые статусы, типы кампаний, типы ваучеров, применимость правил, причины транзакций, результаты погашения, акторы аудита, статусы вебхуков, провайдеры почты и причины сбоев переведены на уровне представления без изменения контрактов API и БД.
4. **Валюты и таймзоны**: `KZT` добавлена первой в список валют, также добавлена `RUB`; добавлены таймзоны `Asia/Almaty`, `Asia/Aqtobe`, `Asia/Qyzylorda`, `Europe/Moscow`.
5. **Типографика**: в `Inter` и `JetBrains_Mono` включён subset `"cyrillic"`, проверено наличие `unicode-range:U+301,U+400-45F...` и `U+460-52F...` в сгенерированном CSS внутри образа `offerkit-ru:20261112`.
6. **Email-шаблоны**: `resetPasswordLink`, `accountCreated`, `passwordResetByAdmin` локализованы на русский язык под брендом `OfferKit`; дефолтная локаль писем — `"ru"`.
7. **Вне области (согласно решению владельца)**: `packages/cli`, `packages/mcp`, `packages/sdk`, `apps/site`, серверные тексты `ORPCError` из `packages/core` (переводятся на клиенте при наличии маппинга по коду/сообщению), автозаписи `loyalty_transaction.note` в БД, транслитерация реферальных кодов, имя сидируемого администратора `"Admin"`.

---

## 4. Результаты проверок

Все сборки и тесты выполнены на финальном коммите `46f864b` (внутри изолированного сборочного контейнера `offerkit-tooling:local` с Node `26.7.0` и `pnpm 11.20.0`, а затем в собранном образе `offerkit-ru:20261112`):

| Проверка | Команда / Среда | Результат | Примечания |
| --- | --- | --- | --- |
| Проверка i18n | `pnpm --filter @offerkit/web i18n:check` | **PASS** | `src/i18n is up to date (0 allowlisted extractor diagnostics).` |
| Typecheck | `pnpm typecheck` | **PASS** | `11 successful, 11 total` (`@offerkit/site`: 0 errors, 0 warnings) |
| Lint | `pnpm lint` | **PASS** | `11 successful, 11 total`, `0 errors` (1 предсуществующий warning в `data-table.tsx:55`) |
| Unit-тесты | `pnpm test` | **PASS** | `9 successful, 9 total`: `@offerkit/web` — 27 passed \| 22 skipped (217 passed \| 49 skipped тестов; пропущены 22 DB-backed e2e файла), `@offerkit/core` — 8 passed \| 2 skipped (47 passed \| 23 skipped), `@offerkit/sdk` — 6 passed, `@offerkit/mcp` — 8 passed, `@offerkit/cli` — 8 passed, `@offerkit/worker` — 1 passed, `@offerkit/site` — 3 passed |
| Production build | `pnpm build` | **PASS** | `6 successful, 6 total` (41 маршрут Next.js + `worker` + `site`) |
| Docker build | `docker build -t offerkit-ru:20261112 .` | **PASS** | Образ `1d8ebd7bf60a` (`428MB`), артефакт `/app/apps/worker/dist/index.js` (`1.9M`) |
| Smoke-тест (изолированный) | `offerkit_ru_smoke` + временные `offerkit_smoke_pg` (`postgres:17-alpine`) и `offerkit_smoke_redis` (`redis:7-alpine`) в сети `offerkit_smoke_net` на `127.0.0.1:3021` | **PASS** | `/sign-in` по умолчанию отдаёт `<html lang="ru"` и русский интерфейс (`Добро пожаловать в OfferKit`, `Войти`, `Пароль`); `Accept-Language: fr-FR,de;q=0.5` → fallback `<html lang="ru"`; `Accept-Language: en-US,en;q=0.9` → `<html lang="en"`; cookie `generaltranslation.locale=en\|it\|nl\|ru` переключает язык; `/oauth/consent` (`OFFERKIT_MCP_ENABLED=true`) → HTTP 200, `<html lang="ru"` (`Подключить ИИ-ассистента`, `Разрешить доступ`, `Отклонить`, `OfferKit`); `/manifest.webmanifest` → русское `description` и `OfferKit`; защищённые `/change-password`, `/dashboard`, `/loyalty` → `307` на `/sign-in`; CSS содержит `Inter`, `JetBrains Mono` и кириллический `unicode-range` (`U+400-45F`, `U+460-52F`); временные контейнеры и сеть удалены |
| Изоляция от сторонних брендов | `grep -rnE` по `/home/ubuntu/offerkit` (исключая `.git`, `node_modules`, `.next`, `dist`, `BONUS_SYSTEM_AUDIT.md`) | **PASS** | `ZERO_DD_MATCHES` |
| Статус продакшена | `docker compose up -d --no-deps web worker` & `curl https://offerkit.52-63-216-84.sslip.io/sign-in` | **DEPLOYED** | `offerkit_web` и `offerkit_worker` запущены на `offerkit-ru:20261112`; публичный `/sign-in` возвращает `HTTP 200`, `<html lang="ru"` и русский интерфейс (`offerkit_postgres` и `offerkit_redis` не затрагивались) |

---

## 5. Отклонения от аудита / UNVERIFIED

### Отклонения от `BONUS_SYSTEM_AUDIT.md`
1. **Кнопка сайдбара (`sidebar.tsx`)**: в аудите упоминались только `aria-label` и `title` на строках 287 и 290; в реальном коде также присутствовал `<span className="sr-only">Toggle Sidebar</span>` на строке 275 — локализованы все три атрибута/элемента.
2. **Дополнительные сырые enum и причины сбоев**: аудит пропустил сырые значения в `voucher-form.tsx` (`DISCOUNT`, `GIFT_CARD`), `rule-form.tsx` (`voucher`, `promotion`, `earn`, `reward`) и сырой вывод `failure.reason` в `insights/page.tsx` — переведены через `enum-labels.ts`.
3. **Дополнительные точки плюрализации баллов**: аудит не включил `loyalty/members/[id]/page.tsx` (тост начисления, остаток `pts`, опция награды) и `referrals/[id]/page.tsx` — переведены с ICU plural.
4. **Конфигурация `gt.config.json`**: аудит предполагал переключение `defaultLocale` в `apps/web/gt.config.json` на `"ru"`; на практике `translations.test.ts:91` и `gt` CLI требуют `defaultLocale === "en"` для экстракции, поэтому `defaultLocale` в конфиге сохранён `"en"`, а runtime-умолчание переведено на `"ru"` в `lib/i18n.ts`, `getLocale.ts` и `lib/email/locale.ts`.
5. **Регистр имени отправителя в `packages/core/src/email/index.ts`**: аудит зафиксировал дефолт `"Offerkit <onboarding@resend.dev>"`, тогда как `templates.test.ts:15-18` строго требует `"OfferKit"` с заглавной `K`; дефолт нормализован до `"OfferKit <onboarding@resend.dev>"`.
6. **Обновлённые предсуществующие unit-тесты**: `i18n.test.ts`, `email/locale.test.ts` и `api-error-message.test.ts` ранее проверяли fallback на `"en"` и passthrough для `insufficient_points`; тесты приведены в соответствие с утверждённым поведением.
7. **Отсутствие Node.js на хосте `aws-vps`**: все команды `pnpm`/`gt` выполнялись в воспроизводимом Docker-контейнере `offerkit-tooling:local`.

### UNVERIFIED в рамках изолированного smoke-теста
- Аутентифицированный рендер внутренних страниц дашборда (`/dashboard`, `/campaigns`, `/loyalty`, `/orders`, `/settings` и др.) в запущенном контейнере вживую через браузер после входа не выполнялся (эндпоинты без сессии штатно вернули `307 -> /sign-in`; словарные ключи и логика проверены unit-тестами `translations.test.ts`, `enum-labels.test.ts`, `api-error-message.test.ts`, `pnpm build` и проверкой публичных/auth-маршрутов).
- Живая отправка SMTP/Resend-письма в smoke-тесте не запускалась (проверено unit-тестами `apps/web/src/lib/email/templates.test.ts` и `locale.test.ts`).
- Использованные ранее в проекте 22 DB-backed интеграционных тест-файла `apps/web` и 2 DB-теста `packages/core` пропущены test runner'ом (`skipped`) из-за отсутствия тестовой БД в окружении сборки.

---

## 6. Найденные связи с ДД

**Не обнаружено.** В коде, переводах, переменных конфигурации, томах и образах OfferKit связей с «Домашним доктором» / `home-doctor-bot` нет. Единственное сетевое соседство — внешняя сеть `dipner-stack_dipner_network` в `docker-compose.override.yml`, используемая исключительно для проксирования трафика через `caddy_proxy`; эта конфигурация не затрагивалась.

---

## 7. Команды отката

На сервере `aws-vps` подготовлен тег отката `offerkit-rollback:20261112` (указывает на исходный образ `89feb9a978ae`) и бэкап compose-файлов в `/home/ubuntu/offerkit-backups/20261112/`.

В случае необходимости мгновенного отката после будущего переключения продакшена:
```bash
ssh aws-vps 'bash -s' <<'EOF'
cd /home/ubuntu/offerkit
cp /home/ubuntu/offerkit-backups/20261112/docker-compose.yml ./docker-compose.yml
cp /home/ubuntu/offerkit-backups/20261112/docker-compose.override.yml ./docker-compose.override.yml
docker tag offerkit-rollback:20261112 ghcr.io/offerkit/offerkit:latest
docker compose up -d web worker
EOF
```

---

## 8. Git

- **Репозиторий на сервере**: `/home/ubuntu/offerkit`
- **Ветка**: `feat/ru-locale` (создана от `main`, базовый коммит `5238376`)
- **Коммиты ветки `feat/ru-locale`**:
  1. `32d49ec` — `feat(web): add Russian locale as default with fonts and emails`
  2. `46f864b` — `feat(web): localize enums, plurals, errors, currencies, and timezones`
- **Рабочее дерево**: отслеживаемые файлы чистые; неотслеживаемые на диске только `.pnpm-store/`, `docker-compose.override.yml` (существовал до локализации) и настоящий отчёт `RU_LOCALIZATION_REPORT.md`.
