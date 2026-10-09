"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar";

export type CommandLink = {
  label: string;
  href: string;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
};

export type CommandGroupDef = {
  label: string;
  links: CommandLink[];
};

export default function SidebarCommand({
  groups,
}: {
  groups: CommandGroupDef[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  // CommandDialog closes itself on select by default. Delaying the push until the
  // close transition has run keeps the dialog visible while navigating instead of
  // flashing the sidebar with the route change still in flight.

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-8 w-full items-center gap-2 rounded-lg border border-input bg-input/30 px-2.5 text-sm text-muted-foreground shadow-xs transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <SearchIcon className="size-4" />
            <span>Search</span>
            <CommandShortcut className="ml-auto">
              <kbd className="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium">
                ⌘K
              </kbd>
            </CommandShortcut>
          </button>
        </SidebarMenuItem>
      </SidebarMenu>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <Command>
          <CommandInput placeholder="Type a command or search…" />
          <CommandList>
            <CommandEmpty>No results found.</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.label} heading={group.label}>
                {group.links.map((link) => (
                  <CommandItem
                    key={link.href}
                    value={`${group.label} ${link.label}`}
                    onSelect={() => go(link.href)}
                  >
                    {link.icon ? <link.icon className="size-4" /> : null}
                    <span>{link.label}</span>
                    {link.hint && (
                      <span className="ml-auto text-xs text-muted-foreground">
                        {link.hint}
                      </span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
