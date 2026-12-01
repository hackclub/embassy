import {
  ActivityIcon,
  BoxesIcon,
  ChartColumnIcon,
  CreditCardIcon,
  FlagIcon,
  FolderKanbanIcon,
  HistoryIcon,
  HomeIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  MegaphoneIcon,
  MessageCircleIcon,
  NotebookPenIcon,
  PackageCheckIcon,
  PackageIcon,
  PlugIcon,
  StoreIcon,
  TrophyIcon,
  UserPlusIcon,
  UsersIcon,
  UsersRoundIcon,
  WalletIcon,
} from "lucide-react";

export type AdminNavLocation = { pathname: string; queue: string | null };

export type AdminNavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  hint?: string;
  superadminOnly?: boolean;
  showsPendingFulfillments?: boolean;
  isActive?: (location: AdminNavLocation) => boolean;
};

export type AdminNavGroup = { label: string; items: AdminNavItem[] };

const isUnder = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

export const adminNavGroups: AdminNavGroup[] = [
  {
    label: "Console",
    items: [
      {
        href: "/admin",
        label: "Overview",
        icon: LayoutDashboardIcon,
        isActive: ({ pathname }) => pathname === "/admin",
      },
      { href: "/admin/analytics", label: "Analytics", icon: ChartColumnIcon },
      {
        href: "/admin/operations",
        label: "Operations",
        icon: ActivityIcon,
        hint: "retries, queues, switches",
      },
    ],
  },
  {
    label: "Passports",
    items: [
      { href: "/admin/orders", label: "Passport orders", icon: PackageIcon },
      { href: "/admin/batches", label: "Batches", icon: BoxesIcon },
    ],
  },
  {
    label: "Review",
    items: [
      { href: "/admin/projects", label: "Projects", icon: FolderKanbanIcon },
      { href: "/admin/journals", label: "Journal reviews", icon: NotebookPenIcon },
    ],
  },
  {
    label: "Shop",
    items: [
      {
        href: "/admin/shop",
        label: "Items",
        icon: StoreIcon,
        hint: "shop catalogue",
        isActive: ({ pathname }) =>
          isUnder(pathname, "/admin/shop") && !isUnder(pathname, "/admin/shop/fulfillment"),
      },
      {
        href: "/admin/shop/fulfillment",
        label: "Fulfillment",
        icon: PackageCheckIcon,
        hint: "prize orders",
        showsPendingFulfillments: true,
        isActive: ({ pathname, queue }) =>
          isUnder(pathname, "/admin/shop/fulfillment") && queue !== "grants",
      },
      {
        href: "/admin/shop/fulfillment?queue=grants",
        label: "Grant queue",
        icon: CreditCardIcon,
        isActive: ({ pathname, queue }) =>
          isUnder(pathname, "/admin/shop/fulfillment") && queue === "grants",
      },
    ],
  },
  {
    label: "Program",
    items: [
      { href: "/admin/yswses", label: "YSWSes", icon: FlagIcon },
      { href: "/admin/organizers", label: "Organizers", icon: UsersRoundIcon },
      { href: "/admin/users", label: "Users & roles", icon: UsersIcon },
      { href: "/admin/raffle", label: "Streak raffle", icon: TrophyIcon },
      { href: "/admin/home", label: "Home page", icon: HomeIcon },
    ],
  },
  {
    label: "Messaging",
    items: [
      {
        href: "/admin/slack",
        label: "Slack DMs",
        icon: MessageCircleIcon,
        isActive: ({ pathname }) =>
          isUnder(pathname, "/admin/slack") && !isUnder(pathname, "/admin/slack/campaigns"),
      },
      { href: "/admin/slack/campaigns", label: "DM campaigns", icon: MegaphoneIcon },
    ],
  },
  {
    label: "System",
    items: [
      {
        href: "/admin/budget",
        label: "Budget",
        icon: WalletIcon,
        hint: "funds and expenses",
        superadminOnly: true,
      },
      { href: "/admin/activity", label: "Activity", icon: HistoryIcon, superadminOnly: true },
      { href: "/admin/sessions", label: "Sessions", icon: KeyRoundIcon, superadminOnly: true },
      { href: "/admin/mcp", label: "MCP", icon: PlugIcon },
    ],
  },
];

export const adminCreateActions: AdminNavItem[] = [
  { href: "/admin/create-order", label: "Passport order", icon: PackageIcon },
  { href: "/admin/register-organizer", label: "Organizer", icon: UserPlusIcon },
];

export function visibleAdminNavGroups(canAudit: boolean): AdminNavGroup[] {
  if (canAudit) return adminNavGroups;
  return adminNavGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.superadminOnly) }))
    .filter((group) => group.items.length > 0);
}

export function isAdminNavItemActive(item: AdminNavItem, location: AdminNavLocation): boolean {
  if (item.isActive) return item.isActive(location);
  return isUnder(location.pathname, item.href);
}
