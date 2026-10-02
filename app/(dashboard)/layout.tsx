export const dynamic = "force-dynamic";

import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUserWithRole, hasRole, ROLE_LABEL } from "@/lib/org";
import { getYSWSContext } from "@/lib/ysws-context";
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
import { ShieldCheckIcon } from "lucide-react";
import DashboardNav from "./dashboard-nav";
import DashboardCommand from "./dashboard-command";
import YSWSSwitcher from "./ysws-switcher";
import NewOrderButton from "./new-order-button";
import UserMenu from "@/components/console/user-menu";
import SegmentBreadcrumb from "@/components/console/segment-breadcrumb";

export const metadata = {
  title: {
    absolute: "Dashboard · Embassy",
  },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUserWithRole();
  const context = user ? await getYSWSContext() : null;
  const canRender =
    !!user && hasRole(user.role, "ORGANIZER") && !!context && context.accessibleYSWSes.length > 0;

  if (!canRender) {
    return (
      <div className="grid min-h-svh place-items-center bg-muted/40 p-6">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className="font-hc text-2xl text-hc-red">Embassy</CardTitle>
            <CardDescription>
              {!user
                ? "Sign in with Hack Club to manage your YSWS and create passport orders."
                : !hasRole(user.role, "ORGANIZER")
                  ? "You're signed in as a participant. If you run a YSWS and want to order passports, ask an admin to register you as an organizer."
                  : "You're signed in as an organizer, but you're not linked to any YSWS yet. Ask an admin to register your YSWS and add you to it."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            {!user ? (
              <Button
                render={<Link href="/api/auth/signin?callbackUrl=/dashboard" />}
                className="w-full"
              >
                Sign in with Hack Club
              </Button>
            ) : (
              <Button variant="outline" render={<Link href="/" />} className="w-full">
                Back home
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const activeUser = user;
  const activeContext = context;
  const displayName = activeUser.name ?? activeUser.email ?? "Organizer";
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
              <SidebarMenuButton size="lg" render={<Link href="/dashboard" />}>
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-hc-blue text-white">
                  <span className="font-hc text-sm leading-none">E</span>
                </div>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-hc text-base text-hc-red">Embassy</span>
                  <span className="text-xs text-muted-foreground">
                    Organizer dashboard
                  </span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <Suspense>
            <YSWSSwitcher
              yswses={activeContext.accessibleYSWSes.map((y) => ({
                yswsId: y.yswsId,
                label: `${y.yswsName} · ${y.orderCount ?? 0} order${
                  (y.orderCount ?? 0) === 1 ? "" : "s"
                }`,
              }))}
            />
          </Suspense>
        </SidebarHeader>
        <SidebarContent>
          <Suspense>
            <DashboardCommand
              canAdmin={hasRole(activeContext.role, "ADMIN")}
              yswses={activeContext.accessibleYSWSes.map((y) => ({
                yswsId: y.yswsId,
                label: `${y.yswsName} · ${y.orgName}`,
              }))}
            />
            <DashboardNav canAdmin={hasRole(activeContext.role, "ADMIN")} />
          </Suspense>
        </SidebarContent>
        <SidebarFooter>
          <UserMenu
            name={displayName}
            email={activeUser.email ?? undefined}
            role={ROLE_LABEL[activeContext.role]}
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
            <Suspense>
              <NewOrderButton
                yswses={activeContext.accessibleYSWSes.map((y) => ({
                  orgId: y.orgId,
                  yswsId: y.yswsId,
                  label: `${y.yswsName} (${y.orgName})`,
                }))}
              />
            </Suspense>
            {hasRole(activeContext.role, "ADMIN") && (
              <Button
                size="sm"
                variant="outline"
                render={<Link href="/admin" />}
                className="hidden sm:inline-flex"
              >
                <ShieldCheckIcon />
                Admin panel
              </Button>
            )}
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
        <main className="flex-1 p-4 md:p-6 lg:p-8">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
