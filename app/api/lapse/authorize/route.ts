import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/org";
import {
  buildAuthorizeUrl,
  getBaseUrl,
  isLapseConfigured,
  newCodeVerifier,
  stateCookieName,
  verifierCookieName,
} from "@/lib/lapse";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  if (!isLapseConfigured()) {
    return NextResponse.redirect(new URL("/me?lapse=unconfigured", getBaseUrl()));
  }

  const random = (bytes: number) =>
    Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
      b.toString(16).padStart(2, "0")
    ).join("");
  const state = random(32);
  const verifier = newCodeVerifier();
  const secure = getBaseUrl().startsWith("https://");
  const cookie = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 600, secure };

  const res = NextResponse.redirect(await buildAuthorizeUrl(state, verifier));
  res.cookies.set(stateCookieName(), state, cookie);
  res.cookies.set(verifierCookieName(), verifier, cookie);
  return res;
}
