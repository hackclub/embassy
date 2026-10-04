export const dynamic = "force-dynamic";

import Link from "next/link";
import SignInButton from "@/components/auth/sign-in-button";
import { prisma } from "@/lib/prisma";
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
import { ToastProvider } from "@/components/console/toaster";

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
            <SignInButton callbackUrl="/admin" className="w-full" />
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

  // Cheap count so the fulfillment nav item shows queue depth from any page.
  const [pendingFulfillments, selfProfile] = await Promise.all([
    prisma.shopOrder.count({
      where: { status: "PENDING" },
    }),
    // Only the caller's own handle: the header shows a person their own name,
    // which is in scope, but the community handle is what staff recognise and
    // it is not PII.
    prisma.user.findUnique({
      where: { id: user.id },
      select: { displayName: true },
    }),
  ]);

  const selfLabel =
    selfProfile?.displayName ?? user.name ?? user.email ?? "Admin";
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
          <AdminNav
            canAudit={hasRole(user.role, "SUPERADMIN")}
            pendingFulfillments={pendingFulfillments}
          />
        </SidebarContent>
        <SidebarFooter>
          <UserMenu
            name={selfLabel}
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
        {/* min-w-0 so a wide table scrolls inside its own overflow container
            instead of setting the min width of the page. */}
        {/* pb clears the sticky bulk bar on pages that use one. */}
        {/* A plain div, not a second <main>: SidebarInset already renders the
            page's single <main> landmark (components/ui/sidebar.tsx), and two
            nested <main> elements are two landmarks, not one. */}
        <div className="min-w-0 flex-1 p-4 pb-24 md:p-6 md:pb-24 lg:p-8 lg:pb-24">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
    </ToastProvider>
  );
}
