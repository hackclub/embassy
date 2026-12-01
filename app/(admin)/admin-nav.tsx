"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BoxesIcon,
  ChartColumnIcon,
  FlagIcon,
  HistoryIcon,
  HomeIcon,
  NotebookPenIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  MessageCircleIcon,
  PackageCheckIcon,
  CreditCardIcon,
  MegaphoneIcon,
  PackageIcon,
  FolderKanbanIcon,
  PlugIcon,
  StoreIcon,
  TrophyIcon,
  UsersIcon,
  UsersRoundIcon,
  WalletIcon,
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
  badge?: boolean;
};

const superadminOnly = new Set(["/admin/activity", "/admin/budget"]);

const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    label: "Overview",
    icon: LayoutDashboardIcon,
    match: (p) => p === "/admin",
  },
  { href: "/admin/orders", label: "Passport orders", icon: PackageIcon },
  { href: "/admin/analytics", label: "Analytics", icon: ChartColumnIcon },
  { href: "/admin/batches", label: "Batches", icon: BoxesIcon },
  { href: "/admin/projects", label: "Projects", icon: FolderKanbanIcon },
  { href: "/admin/journals", label: "Journal reviews", icon: NotebookPenIcon },
  { href: "/admin/home", label: "Home page", icon: HomeIcon },
  { href: "/admin/shop", label: "Shop", icon: StoreIcon },
  {
    href: "/admin/shop/fulfillment",
    label: "Fulfillment",
    icon: PackageCheckIcon,
    badge: true,
  },
  {
    href: "/admin/shop/fulfillment?queue=grants",
    label: "Grant queue",
    icon: CreditCardIcon,
  },
  { href: "/admin/yswses", label: "YSWSes", icon: FlagIcon },
  { href: "/admin/organizers", label: "Organizers", icon: UsersRoundIcon },
  { href: "/admin/users", label: "Users & roles", icon: UsersIcon },
  { href: "/admin/raffle", label: "Streak raffle", icon: TrophyIcon },
  { href: "/admin/slack", label: "Slack DMs", icon: MessageCircleIcon },
  {
    href: "/admin/slack/campaigns",
    label: "DM campaigns",
    icon: MegaphoneIcon,
  },
  { href: "/admin/budget", label: "Budget", icon: WalletIcon },
  { href: "/admin/activity", label: "Activity", icon: HistoryIcon },
  { href: "/admin/sessions", label: "Sessions", icon: KeyRoundIcon },
  { href: "/admin/mcp", label: "MCP", icon: PlugIcon },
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

  const items = canAudit ? NAV_ITEMS : NAV_ITEMS.filter((item) => !superadminOnly.has(item.href));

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
