"use client";

import {
  BoxesIcon,
  FlagIcon,
  FolderKanbanIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  PackageCheckIcon,
  PackageIcon,
  PlusIcon,
  ShieldCheckIcon,
  StoreIcon,
  TrophyIcon,
  UserPlusIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import SidebarCommand from "@/components/console/sidebar-command";

export default function AdminCommand({ canAudit }: { canAudit: boolean }) {
  return (
    <SidebarCommand
      groups={[
        {
          label: "Navigate",
          links: [
            { label: "Overview", href: "/admin", icon: LayoutDashboardIcon },
            { label: "Passport orders", href: "/admin/orders", icon: PackageIcon },
            // Gated on requireAdminPage() in its own page, not SUPERADMIN-only.
            { label: "Batches", href: "/admin/batches", icon: BoxesIcon },
            { label: "Projects", href: "/admin/projects", icon: FolderKanbanIcon },
            { label: "Shop", href: "/admin/shop", icon: StoreIcon },
            {
              label: "Fulfillment",
              href: "/admin/shop/fulfillment",
              icon: PackageCheckIcon,
              hint: "prize orders",
            },
            { label: "YSWSes", href: "/admin/yswses", icon: FlagIcon },
            { label: "Organizers", href: "/admin/organizers", icon: UsersRoundIcon },
            { label: "Users & roles", href: "/admin/users", icon: UsersIcon },
            { label: "Streak raffle", href: "/admin/raffle", icon: TrophyIcon },
            // SUPERADMIN-only, and stays that way: the whole /admin/roles and
            // /admin/activity surface is audit data.
            ...(canAudit
              ? [
                  {
                    label: "Activity",
                    href: "/admin/activity",
                    icon: HistoryIcon,
                  },
                ]
              : []),
          ],
        },
        {
          label: "Actions",
          links: [
            {
              label: "Create passport order",
              href: "/admin/create-order",
              icon: PlusIcon,
            },
            {
              label: "Register organizer",
              href: "/admin/register-organizer",
              icon: UserPlusIcon,
            },
          ],
        },
        {
          label: "Shortcuts",
          links: [
            { label: "View site", href: "/", icon: ShieldCheckIcon, hint: "public site" },
            { label: "Organizer dashboard", href: "/dashboard", icon: UsersRoundIcon },
          ],
        },
      ]}
    />
  );
}
