import { requireDashboardSession } from "@/lib/session";
import { Dashboard } from "@/components/admin/Dashboard";

export default async function DashboardPage() {
  // Страница доступна всем ролям, включая Консультанта; нужна только сессия.
  await requireDashboardSession();
  return <Dashboard />;
}
