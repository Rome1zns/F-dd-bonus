import Link from "next/link";
import { Plus } from "lucide-react";
import { CustomersTable } from "@/components/admin/CustomersTable";
import { Button } from "@/components/ui/button";
import { isOwner } from "@/lib/roles";
import { getDashboardRole, requireDashboardSession } from "@/lib/session";

export default async function CustomersPage() {
  const role = getDashboardRole(await requireDashboardSession());
  const owner = isOwner(role);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Клиенты</h1>
        {owner ? (
          <Button render={<Link href="/customers/new" />}>
            <Plus className="size-4" />
            Новый клиент
          </Button>
        ) : null}
      </header>
      <CustomersTable canManage={owner} />
    </div>
  );
}
