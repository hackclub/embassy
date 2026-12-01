"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ExternalLinkIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  PackageIcon,
  ShieldCheckIcon,
} from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";

type NavItem = {
  label: string;
  view: "overview" | "orders" | "api";
  icon: React.ComponentType<{ className?: string }>;
};

const ITEMS: NavItem[] = [
  { label: "Overview", view: "overview", icon: LayoutDashboardIcon },
  { label: "Orders", view: "orders", icon: PackageIcon },
  { label: "API integration", view: "api", icon: KeyRoundIcon },
];

export default function DashboardNav({ canAdmin }: { canAdmin: boolean }) {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const view = searchParams.get("view") ?? "overview";

  const hrefFor = (target: NavItem["view"]) => {
    const params = new URLSearchParams(searchParams.toString());
    if (target === "overview") {
      params.delete("view");
    } else {
      params.set("view", target);
    }
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  const isActive = (item: NavItem) =>
    pathname === "/dashboard" && item.view === view;

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>Workspace</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {ITEMS.map((item) => (
              <SidebarMenuItem key={item.view}>
                <SidebarMenuButton
                  isActive={isActive(item)}
                  tooltip={item.label}
                  render={<Link href={hrefFor(item.view)} />}
                >
                  <item.icon />
                  <span>{item.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      {canAdmin && (
        <>
          <SidebarSeparator />
          <SidebarGroup>
            <SidebarGroupLabel>Advanced</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Admin panel"
                    render={<Link href="/admin" />}
                  >
                    <ShieldCheckIcon />
                    <span>Admin panel</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="View site"
                    render={<Link href="/" />}
                  >
                    <ExternalLinkIcon />
                    <span>View site</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </>
      )}
    </>
  );
}
