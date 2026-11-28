export const maintenancePath = "/migrating";

// sign-in has to keep working so allowed people can get past the page
const alwaysOpenPaths = [
  maintenancePath,
  "/api/auth",
  "/auth/signin",
  "/auth/popup-close",
  "/api/health",
  "/_next",
  "/favicon.ico",
  "/robots.txt",
];

const staticAssetPattern = /\.(png|jpe?g|gif|svg|ico|webp|avif|css|js|map|woff2?|otf|ttf)$/i;

export function isMaintenanceOn(flag = process.env.MAINTENANCE_MODE): boolean {
  return flag === "1" || flag?.toLowerCase() === "true";
}

export function maintenanceAllowedEmails(list = process.env.MAINTENANCE_ALLOW_EMAILS): string[] {
  return (list ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function canBypassMaintenance(
  email: string | null | undefined,
  allowed: string[] = maintenanceAllowedEmails(),
): boolean {
  if (!email) return false;
  return allowed.includes(email.trim().toLowerCase());
}

export function isOpenDuringMaintenance(pathname: string): boolean {
  if (alwaysOpenPaths.some((path) => pathname === path || pathname.startsWith(path + "/"))) {
    return true;
  }
  return !pathname.startsWith("/api/") && staticAssetPattern.test(pathname);
}
