"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

const SECTION_LABELS: Record<string, string> = {
  admin: "Admin",
  dashboard: "Dashboard",
  orders: "Passport orders",
  shop: "Shop",
  submissions: "Submissions",
  yswses: "YSWSes",
  organizers: "Organizers",
  users: "Users & roles",
  activity: "Activity",
  roles: "Roles",
  "create-order": "Create passport order",
  "register-organizer": "Register organizer",
  fulfillment: "Fulfillment",
  campaigns: "Campaigns",
  slack: "Slack DMs",
  edit: "Edit",
  state: "Update state",
};

export default function SegmentBreadcrumb() {
  const pathname = usePathname() ?? "";
  const segments = pathname.split("/").filter(Boolean);

  const crumbs: { label: string; href?: string; isId: boolean }[] = [
    { label: "Embassy", href: "/", isId: false },
  ];
  let acc = "";
  segments.forEach((segment, i) => {
    acc += `/${segment}`;
    const isLast = i === segments.length - 1;
    const isId = /^[a-z0-9]{18,}$/.test(segment);
    crumbs.push({
      label: isId
        ? `${segment.slice(0, 8)}…`
        : SECTION_LABELS[segment] ?? segment,
      href: !isLast && !isId ? acc : undefined,
      isId,
    });
  });

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <BreadcrumbList className="text-xs">
        {crumbs.map((crumb, i) => (
          <Fragment key={i}>
            {i > 0 && <BreadcrumbSeparator className="shrink-0" />}
            <BreadcrumbItem className="min-w-0">
              {crumb.href ? (
                <BreadcrumbLink
                  render={<Link href={crumb.href} />}
                  className="truncate"
                >
                  {crumb.label}
                </BreadcrumbLink>
              ) : i === crumbs.length - 1 ? (
                <BreadcrumbPage className="truncate">
                  {crumb.label}
                </BreadcrumbPage>
              ) : (
                <span className="truncate text-muted-foreground">
                  {crumb.label}
                </span>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </nav>
  );
}
