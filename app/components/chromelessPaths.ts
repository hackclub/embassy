export function isGuidesPath(pathname: string): boolean {
  return pathname === "/guides" || pathname.startsWith("/guides/");
}
