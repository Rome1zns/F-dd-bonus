import type { ComponentType } from "react";
import { msg } from "gt-next";
import {
  Cable,
  Home,
  Scale,
  ShoppingBag,
  SlidersHorizontal,
  Users,
} from "lucide-react";

export interface DashboardSectionItem {
  href: string;
  label: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  /** Показывать только пользователю с ролью admin (Владелец / Администратор). */
  adminOnly?: boolean;
  /** Показывать только если включён MCP OAuth. */
  requiresHostedMcp?: boolean;
}

export interface DashboardSection {
  label: string;
  items: DashboardSectionItem[];
}

/**
 * Упрощённая навигация «Бонусная Система 24» строго по ТЗ: ровно 6 разделов.
 * Служебные страницы (/settings/api-keys, /settings/audit-log, /settings/users)
 * остаются доступными по прямым ссылкам из разделов «Правила» и «Интеграции».
 */
export const dashboardSections: DashboardSection[] = [
  {
    label: msg("Меню"),
    items: [
      {
        href: "/dashboard",
        label: msg("Дашборд"),
        description: msg("Главная панель: сводка по бонусной программе."),
        icon: Home,
      },
      {
        href: "/customers",
        label: msg("Клиенты"),
        description: msg("Поиск клиентов, бонусные балансы и история операций."),
        icon: Users,
      },
      {
        href: "/orders",
        label: msg("Операции"),
        description: msg("Журнал чеков 1С, списания и начисления бонусов."),
        icon: ShoppingBag,
      },
      {
        href: "/reconciliation",
        label: msg("Сверка с 1С"),
        description: msg("Z-отчёты закрытия смен 1С, расхождения и экспорт в Excel."),
        icon: Scale,
        adminOnly: true,
      },
      {
        href: "/bonus-rules",
        label: msg("Правила"),
        description: msg("Маржинальные группы, уровни, FIFO, калькулятор и конфигуратор."),
        icon: SlidersHorizontal,
        adminOnly: true,
      },
      {
        href: "/integrations",
        label: msg("Интеграции"),
        description: msg("Кассовый протокол 1С:Бухгалтерия КЗ, WhatsApp Baileys, API-ключи и симулятор."),
        icon: Cable,
        adminOnly: true,
      },
    ],
  },
];
