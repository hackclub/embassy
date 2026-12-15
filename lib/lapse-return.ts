import { NextResponse } from "next/server";
import { getBaseUrl } from "@/lib/base-url";

const returnCookieBase = "lapse_return";
const defaultReturnPath = "/me/projects";
const journalPathPattern = /^\/me\/journal\/c[a-z0-9]{20,30}$/;

export function lapseReturnCookieName(): string {
  return getBaseUrl().startsWith("https://")
    ? `__Host-${returnCookieBase}`
    : returnCookieBase;
}

export function safeLapseReturnPath(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  if (raw === defaultReturnPath || journalPathPattern.test(raw)) return raw;
  return null;
}

export function lapseReturnRedirect(
  returnTo: string | null | undefined,
  status: string,
  httpStatus?: number,
): NextResponse {
  const path = safeLapseReturnPath(returnTo) ?? defaultReturnPath;
  return NextResponse.redirect(
    new URL(`${path}?lapse=${encodeURIComponent(status)}`, getBaseUrl()),
    httpStatus,
  );
}
