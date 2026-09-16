"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardCheckIcon,
  FlagIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  PackageIcon,
  StoreIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match?: (pathname: string) => boolean;
};

const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Overview",
    icon: LayoutDashboardIcon,
    match: (p) => p === "/admin",
  },
  { href: "/admin/orders", label: "Passport orders", icon: PackageIcon },
  { href: "/admin/shop", label: "Shop", icon: StoreIcon },
  { href: "/admin/submissions", label: "Submissions", icon: ClipboardCheckIcon },
  { href: "/admin/yswses", label: "YSWSes", icon: FlagIcon },
  { href: "/admin/organizers", label: "Organizers", icon: UsersRoundIcon },
  { href: "/admin/users", label: "Users & roles", icon: UsersIcon },
  { href: "/admin/activity", label: "Activity", icon: HistoryIcon },
];

const QUICK_ACTIONS: NavItem[] = [
  { href: "/admin/create-order", label: "Create passport order", icon: PackageIcon },
  { href: "/admin/register-organizer", label: "Register organizer", icon: UsersRoundIcon },
];

export default function AdminNav({ canAudit }: { canAudit: boolean }) {
  const pathname = usePathname() ?? "";

  const items = canAudit ? NAV_ITEMS : NAV_ITEMS.filter((i) => i.href !== "/admin/activity");

  const isActive = (item: NavItem) =>
    item.match
      ? item.match(pathname)
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>Administration</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {items.map((item) => (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  isActive={isActive(item)}
                  tooltip={item.label}
                  render={<Link href={item.href} />}
                >
                  <item.icon />
                  <span>{item.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      <SidebarGroup>
        <SidebarGroupLabel>Quick actions</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {QUICK_ACTIONS.map((item) => (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  isActive={isActive(item)}
                  tooltip={item.label}
                  render={<Link href={item.href} />}
                >
                  <item.icon />
                  <span>{item.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}
