"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { isAdminNavItemActive, visibleAdminNavGroups } from "./adminNavItems";

export default function AdminNav({
  canAudit,
  pendingFulfillments = 0,
}: {
  canAudit: boolean;
  pendingFulfillments?: number;
}) {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const location = { pathname, queue: searchParams?.get("queue") ?? null };

  return (
    <>
      {visibleAdminNavGroups(canAudit).map((group) => (
        <SidebarGroup key={group.label} className="py-1">
          <SidebarGroupLabel className="h-7 text-[0.7rem] font-medium tracking-wide text-sidebar-foreground/55 uppercase">
            {group.label}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map((item) => {
                const count =
                  item.showsPendingFulfillments && pendingFulfillments > 0
                    ? pendingFulfillments
                    : null;
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      isActive={isAdminNavItemActive(item, location)}
                      tooltip={count ? `${item.label} (${count} waiting)` : item.label}
                      render={<Link href={item.href} />}
                    >
                      <item.icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                    {count !== null && (
                      <SidebarMenuBadge className="rounded-full bg-primary/15 px-1.5 text-primary">
                        {count}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}
