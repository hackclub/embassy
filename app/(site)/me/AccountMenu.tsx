"use client";

import Link from "next/link";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ThemeMenuTiles from "@/components/theme/ThemeMenuTiles";

const itemClass = "min-h-11 cursor-pointer px-3 text-base";

export default function AccountMenu({
  username,
  current,
  children,
}: {
  username: string | null;
  current: boolean;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Your profile and settings"
        aria-current={current ? "page" : undefined}
        className="relative z-1 flex h-11 w-13 shrink-0 cursor-pointer items-center justify-center rounded-[0.625rem] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
      >
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56 font-polysans">
        <DropdownMenuItem
          className={itemClass}
          render={<Link href={username ? `/u/${username}` : "/me/settings"} />}
        >
          {username ? "My profile" : "Set up your profile"}
        </DropdownMenuItem>
        <DropdownMenuItem className={itemClass} render={<Link href="/me/settings" />}>
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <ThemeMenuTiles />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
