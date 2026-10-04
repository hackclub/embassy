"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BoxesIcon,
  FlagIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  PackageCheckIcon,
  PackageIcon,
  FolderKanbanIcon,
  StoreIcon,
  TrophyIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match?: (pathname: string) => boolean;
  /** Render a count of orders waiting to be worked. */
  badge?: boolean;
};

const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Overview",
    icon: LayoutDashboardIcon,
    match: (p) => p === "/admin",
  },
  { href: "/admin/orders", label: "Passport orders", icon: PackageIcon },
  // The pick-and-pack run page. It gates itself on requireAdminPage() and is
  // not SUPERADMIN-only (the legal-name column is withheld inside it instead),
  // so it sits outside the canAudit filter below rather than inside it.
  { href: "/admin/batches", label: "Batches", icon: BoxesIcon },
  { href: "/admin/projects", label: "Projects", icon: FolderKanbanIcon },
  { href: "/admin/shop", label: "Shop", icon: StoreIcon },
  {
    href: "/admin/shop/fulfillment",
    label: "Fulfillment",
    icon: PackageCheckIcon,
    badge: true,
  },
  { href: "/admin/yswses", label: "YSWSes", icon: FlagIcon },
  { href: "/admin/organizers", label: "Organizers", icon: UsersRoundIcon },
  { href: "/admin/users", label: "Users & roles", icon: UsersIcon },
  { href: "/admin/raffle", label: "Streak raffle", icon: TrophyIcon },
  { href: "/admin/activity", label: "Activity", icon: HistoryIcon },
];

const QUICK_ACTIONS: NavItem[] = [
  { href: "/admin/create-order", label: "Create passport order", icon: PackageIcon },
  { href: "/admin/register-organizer", label: "Register organizer", icon: UsersRoundIcon },
];

export default function AdminNav({
  canAudit,
  pendingFulfillments = 0,
}: {
  canAudit: boolean;
  pendingFulfillments?: number;
}) {
  const pathname = usePathname() ?? "";

  const items = canAudit ? NAV_ITEMS : NAV_ITEMS.filter((i) => i.href !== "/admin/activity");

  const isActive = (item: NavItem) =>
    item.match
      ? item.match(pathname)
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const badgeCount = (item: NavItem) =>
    item.badge && pendingFulfillments > 0 ? pendingFulfillments : null;

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>Administration</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {items.map((item) => {
              const count = badgeCount(item);
              return (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    isActive={isActive(item)}
                    tooltip={count ? `${item.label} (${count} waiting)` : item.label}
                    render={<Link href={item.href} />}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                  {count !== null && <SidebarMenuBadge>{count}</SidebarMenuBadge>}
                </SidebarMenuItem>
              );
            })}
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
