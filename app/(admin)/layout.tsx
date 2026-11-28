export const dynamic = "force-dynamic";

import Link from "next/link";
import SignInButton from "@/components/auth/sign-in-button";
import theme from "@/app/embassyTheme.module.css";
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
import { preferredName } from "@/lib/user-name";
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
      <div className={`${theme.admin} ${theme.paper} grid min-h-svh place-items-center p-6`}>
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className={`${theme.heading} text-2xl`}>Embassy</CardTitle>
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

  const selfProfile = await prisma.user.findUnique({
    where: { id: user.id },
    select: { displayName: true },
  });
  const selfLabel = preferredName(
    { displayName: selfProfile?.displayName, name: user.name, email: user.email },
    "Admin",
  );

  if (!hasRole(user.role, "ADMIN")) {
    return (
      <div className={`${theme.admin} ${theme.paper} grid min-h-svh place-items-center p-6`}>
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle className={`${theme.heading} text-2xl`}>Admin access required</CardTitle>
            <CardDescription>
              You&apos;re signed in as <strong>{selfLabel}</strong> (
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

  const pendingFulfillments = await prisma.shopOrder.count({
    where: { status: "PENDING" },
  });

  const initials = selfLabel
    .split(/\s+/)
    .map((part: string) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <ToastProvider>
      <SidebarProvider className={`${theme.admin} ${theme.paper}`}>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<Link href="/admin" />}>
                <div className={`${theme.adminBadge} flex aspect-square size-8 items-center justify-center`}>
                  <span className={`${theme.heading} text-lg leading-none`}>E</span>
                </div>
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className={`${theme.heading} text-lg text-foreground`}>
                    Embassy
                  </span>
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
        <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-govuk-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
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
        <div className="min-w-0 flex-1 p-4 pb-24 md:p-6 md:pb-24 lg:p-8 lg:pb-24">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
    </ToastProvider>
  );
}
