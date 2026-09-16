"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Building2Icon, ChevronsUpDownIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

export default function YSWSSwitcher({
  yswses,
}: {
  yswses: { yswsId: string; label: string }[];
}) {
  const pathname = usePathname() ?? "/dashboard";
  const searchParams = useSearchParams();

  if (yswses.length <= 1) return null;

  const requested = searchParams.get("ysws");
  const active =
    yswses.find((y) => y.yswsId === requested) ?? yswses[0]!;

  const hrefFor = (yswsId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("ysws", yswsId);
    return `${pathname}?${params.toString()}`;
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="bg-sidebar-accent/60"
                tooltip={active.label}
              />
            }
          >
            <Building2Icon />
            <span className="truncate">{active.label}</span>
            <ChevronsUpDownIcon className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="bottom"
            align="start"
            className="w-(--anchor-width) min-w-56 rounded-lg"
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Switch YSWS
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {yswses.map((ysws) => (
              <DropdownMenuItem
                key={ysws.yswsId}
                render={<Link href={hrefFor(ysws.yswsId)} />}
              >
                <span className="truncate">{ysws.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
