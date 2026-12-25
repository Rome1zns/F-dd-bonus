import { redirect } from "next/navigation";
import {
  getDashboardRole,
  requireDashboardSession,
  userMustChangePassword,
} from "@/lib/session";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { DashboardNav } from "@/components/dashboard/nav";
import { UserMenu } from "@/components/dashboard/user-menu";
import { DashboardWorkspaceBrand } from "@/components/dashboard/workspace-brand";
import { roleLabel } from "@/lib/roles";
import { isHostedMcpEnabled } from "@/lib/hosted-mcp";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await requireDashboardSession();
  if (userMustChangePassword(session)) redirect("/change-password");

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <DashboardWorkspaceBrand />
        </SidebarHeader>
        <SidebarContent>
          <DashboardNav
            role={getDashboardRole(session)}
            hostedMcpEnabled={isHostedMcpEnabled()}
          />
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <UserMenu
                name={session.user.name}
                email={session.user.email}
                roleLabel={roleLabel(getDashboardRole(session))}
              />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-background px-4">
          <div className="flex items-center gap-2">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mx-2 h-4" />
            <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
              <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />
              Бонусная Система 24
              <span className="text-muted-foreground font-normal">· Домашний доктор</span>
            </span>
          </div>
        </header>
        <div className="flex flex-1 flex-col gap-4 p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
