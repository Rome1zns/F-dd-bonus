"use client";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";

const BRAND_NAME = "Домашний доктор";
const BRAND_SUBTITLE = "Бонусная Система 24";

export function workspaceInitial(name: string) {
  return name.trim().charAt(0).toLocaleUpperCase() || "W";
}

export function DashboardWorkspaceBrand() {
  return (
    <div className="flex items-center gap-2 px-2 py-1.5">
      <Avatar className="size-8 rounded-[0.65rem] bg-primary text-primary-foreground shadow-xs">
        <AvatarFallback className="rounded-[0.65rem] bg-primary text-xs font-semibold text-primary-foreground">
          {workspaceInitial(BRAND_NAME)}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col leading-none group-data-[collapsible=icon]:hidden">
        <span className="truncate text-sm font-semibold">{BRAND_NAME}</span>
        <span className="mt-1 truncate text-xs text-muted-foreground">{BRAND_SUBTITLE}</span>
      </div>
    </div>
  );
}
