export const dynamic = "force-dynamic";

import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUserWithRole, hasRole, ROLE_LABEL } from "@/lib/org";
import { prisma } from "@/lib/prisma";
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
import { ToastProvider } from "@/components/console/toaster";
import SignInButton from "@/components/auth/sign-in-button";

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
              <SignInButton callbackUrl="/dashboard" className="w-full" />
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
  // Only the caller's own handle: the header shows a person their own name,
  // which is in scope, but the community handle is what staff recognise and it
  // is not PII. `activeUser.name` is the legal name and stays the fallback.
  const selfProfile = await prisma.user.findUnique({
    where: { id: activeUser.id },
    select: { displayName: true },
  });
  const selfLabel =
    selfProfile?.displayName ?? activeUser.name ?? activeUser.email ?? "Organizer";
  const initials = selfLabel
    .split(/\s+/)
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <ToastProvider>
      <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<Link href="/dashboard" />}>
                {/* bg-hc-blue (#01bbff) is not in the palette and put white on
                    it at 2.20:1. bg-primary is the console's own near-black,
                    which is what the primary Button already uses. */}
                <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <span className="font-hc text-sm leading-none">E</span>
                </div>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-hc text-base text-foreground">
                    Embassy
                  </span>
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
            name={selfLabel}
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
        {/* min-w-0 so a wide table scrolls inside its own overflow container
            instead of setting the min width of the page, same reasoning as the
            admin layout. TableCell is whitespace-nowrap, so the orders list
            overflowed the viewport on phones without this. */}
        {/* Not a <main>: SidebarInset already renders the page's single <main>
            landmark (components/ui/sidebar.tsx), and two nested <main>
            elements are two landmarks, not one. `id="main-content"` is kept
            so anything anchored to it still resolves. */}
        <div id="main-content" className="min-w-0 flex-1 p-4 md:p-6 lg:p-8">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
    </ToastProvider>
  );
}
