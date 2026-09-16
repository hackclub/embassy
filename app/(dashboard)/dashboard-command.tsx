"use client";

import {
  Building2Icon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  PackageIcon,
  ShieldCheckIcon,
} from "lucide-react";
import SidebarCommand from "@/components/console/sidebar-command";

export default function DashboardCommand({
  yswses,
  canAdmin,
}: {
  yswses: { yswsId: string; label: string }[];
  canAdmin: boolean;
}) {
  return (
    <SidebarCommand
      groups={[
        {
          label: "Navigate",
          links: [
            { label: "Overview", href: "/dashboard", icon: LayoutDashboardIcon },
            {
              label: "Orders",
              href: "/dashboard?view=orders",
              icon: PackageIcon,
            },
            {
              label: "API integration",
              href: "/dashboard?view=api",
              icon: KeyRoundIcon,
            },
          ],
        },
        {
          label: "Your YSWSes",
          links: yswses.map((y) => ({
            label: y.label,
            href: `/dashboard?ysws=${y.yswsId}`,
            icon: Building2Icon,
          })),
        },
        ...(canAdmin
          ? [
              {
                label: "Shortcuts",
                links: [
                  {
                    label: "Admin panel",
                    href: "/admin",
                    icon: ShieldCheckIcon,
                  },
                  { label: "View site", href: "/", icon: LayoutDashboardIcon },
                ],
              },
            ]
          : []),
      ]}
    />
  );
}
