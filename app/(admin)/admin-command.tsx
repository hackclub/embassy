"use client";

import { ExternalLinkIcon, UsersRoundIcon } from "lucide-react";
import SidebarCommand from "@/components/console/sidebar-command";
import { adminCreateActions, visibleAdminNavGroups } from "./adminNavItems";

export default function AdminCommand({ canAudit }: { canAudit: boolean }) {
  return (
    <SidebarCommand
      groups={[
        ...visibleAdminNavGroups(canAudit).map((group) => ({
          label: group.label,
          links: group.items.map(({ label, href, icon, hint }) => ({ label, href, icon, hint })),
        })),
        {
          label: "Create",
          links: adminCreateActions.map(({ label, href, icon }) => ({
            label: `New ${label.toLowerCase()}`,
            href,
            icon,
          })),
        },
        {
          label: "Shortcuts",
          links: [
            { label: "View site", href: "/", icon: ExternalLinkIcon, hint: "public site" },
            { label: "Organizer dashboard", href: "/dashboard", icon: UsersRoundIcon },
          ],
        },
      ]}
    />
  );
}
