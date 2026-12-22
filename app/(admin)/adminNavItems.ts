import {
  ActivityIcon,
  BoxesIcon,
  FlagIcon,
  HeartIcon,
  HomeIcon,
  LayoutDashboardIcon,
  MegaphoneIcon,
  MessageCircleIcon,
  MessageSquareWarningIcon,
  NotebookPenIcon,
  PackageIcon,
  PlugIcon,
  TagsIcon,
  TargetIcon,
  TrophyIcon,
  UserPlusIcon,
  UsersRoundIcon,
  WrenchIcon,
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
      {
        href: "/admin/journals",
        label: "Journal reviews",
        icon: NotebookPenIcon,
      },
    ],
  },
  {
    label: "Program",
    items: [
      { href: "/admin/yswses", label: "YSWSes", icon: FlagIcon },
      { href: "/admin/organizers", label: "Organizers", icon: UsersRoundIcon },
      { href: "/admin/raffle", label: "Streak raffle", icon: TrophyIcon },
      { href: "/admin/reviewerTips", label: "Reviewer tips", icon: HeartIcon },
      { href: "/admin/goals", label: "Community goals", icon: TargetIcon },
      { href: "/admin/profileTags", label: "Badges", icon: TagsIcon },
      {
        href: "/admin/profileReports",
        label: "Profile reports",
        icon: MessageSquareWarningIcon,
      },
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
          isUnder(pathname, "/admin/slack") &&
          !isUnder(pathname, "/admin/slack/campaigns"),
      },
      {
        href: "/admin/slack/campaigns",
        label: "DM campaigns",
        icon: MegaphoneIcon,
      },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/projectTools", label: "Project tools", icon: WrenchIcon },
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
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.superadminOnly),
    }))
    .filter((group) => group.items.length > 0);
}

export function isAdminNavItemActive(
  item: AdminNavItem,
  location: AdminNavLocation,
): boolean {
  if (item.isActive) return item.isActive(location);
  return isUnder(location.pathname, item.href);
}
