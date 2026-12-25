/**
 * Роли панели. В БД остаются значения admin/member (миграции не нужны):
 *  - admin  -> «Владелец / Администратор» (полный доступ)
 *  - member -> «Консультант» (поиск клиентов, балансы, история; настройки скрыты)
 */
export type DashboardRole = "admin" | "member";

export function roleLabel(role: DashboardRole): string {
  return role === "admin" ? "Владелец / Администратор" : "Консультант";
}

export function isOwner(role: DashboardRole): boolean {
  return role === "admin";
}

/** Разделы, доступные Консультанту (чтение/операции). Остальное — только владельцу. */
export const CONSULTANT_PATH_PREFIXES = [
  "/dashboard",
  "/customers",
  "/orders",
  "/redemptions",
  "/insights",
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Чистая проверка доступа к пути панели. Неизвестные пути для Консультанта закрыты. */
export function canAccessPath(role: DashboardRole, pathname: string): boolean {
  if (isOwner(role)) return true;
  const path = (pathname.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";
  return CONSULTANT_PATH_PREFIXES.some((p) => matchesPrefix(path, p));
}
