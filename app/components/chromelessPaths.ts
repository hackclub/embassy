export function isGuidesPath(pathname: string): boolean {
  // the docs share the guide pages' layout
  return ["/guides", "/docs"].some((root) => pathname === root || pathname.startsWith(root + "/"));
}
