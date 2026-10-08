/**
 * Is this host reachable from the public internet?
 *
 * A pure predicate with no imports, deliberately. It guards every URL a maker
 * can save on a project, and it used to live in `lib/unified.ts` — which also
 * pulls in Prisma, Hackatime and R2. Importing it from there dragged that whole
 * graph into any module that only needed to check a hostname, so it moved here:
 * one function, nothing else, safe to reach for from a zod schema.
 */
export function isPubliclyRoutableHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost")) return false;
  if (h === "::1" || h === "::" || h === "0.0.0.0") return false;
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h)) return false;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return false;

  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 10 || a === 127 || a === 0) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a >= 224) return false;
    return true;
  }
  return h.includes(".");
}
