export const dynamic = "force-dynamic";

import Link from "next/link";
import {
  getCurrentUserWithRole,
  hasRole,
  ROLE_LABEL,
} from "@/lib/org";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import AdminNav from "./admin-nav";
import AdminCommand from "./admin-command";
import UserMenu from "@/components/console/user-menu";
import SegmentBreadcrumb from "@/components/console/segment-breadcrumb";

export const metadata = {
  title: {
    absolute: "Admin · Embassy",
  },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUserWithRole();

  if (!user) {
    return (
      <div className="grid min-h-svh place-items-center bg-muted/40 p-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className="font-hc text-2xl text-hc-red">Embassy</CardTitle>
            <CardDescription>
              Sign in with Hack Club to manage organizers, orders and the
              shop. Project review happens in Ari.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/api/auth/signin?callbackUrl=/admin" />} className="w-full">
              Sign in with Hack Club
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!hasRole(user.role, "ADMIN")) {
    return (
      <div className="grid min-h-svh place-items-center bg-muted/40 p-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Admin access required</CardTitle>
            <CardDescription>
              You&apos;re signed in as{" "}
              <strong>{user.name ?? user.email}</strong> (
              {ROLE_LABEL[user.role]}). Ask a superadmin for access.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Button render={<Link href="/" />} variant="outline">
              Back to site
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const displayName = user.name ?? user.email ?? "Admin";
  const initials = displayName
    .split(/\s+/)
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<Link href="/admin" />}>
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-hc-red text-white">
                  <span className="font-hc text-sm leading-none">E</span>
                </div>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-hc text-base text-hc-red">Embassy</span>
                  <span className="text-xs text-muted-foreground">
                    Admin console
                  </span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <AdminCommand canAudit={hasRole(user.role, "SUPERADMIN")} />
          <AdminNav canAudit={hasRole(user.role, "SUPERADMIN")} />
        </SidebarContent>
        <SidebarFooter>
          <UserMenu
            name={displayName}
            email={user.email ?? undefined}
            role={ROLE_LABEL[user.role]}
            initials={initials}
          />
        </SidebarFooter>
      </Sidebar>

      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="!h-4 data-[orientation=vertical]:h-4"
          />
          <SegmentBreadcrumb />
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              render={<Link href="/" />}
              className="text-muted-foreground"
            >
              View site
            </Button>
          </div>
        </header>
        {/* min-w-0 for the same reason as SidebarInset: this is a flex child of a
            column flexbox, and without it the wide tables inside set the min
            width and the page scrolls sideways instead of the table scrolling
            within its own overflow container. */}
        <main className="min-w-0 flex-1 p-4 md:p-6 lg:p-8">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
