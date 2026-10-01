import { expect, test } from "bun:test";
import { isSameOrigin } from "./same-origin";

// baseUrl stands in for AUTH_URL, deliberately different from the request origin
// so the two independent accept-paths are exercised apart.
const BASE = "https://auth-url.example";
const ORIGIN = "https://request-host.example";

function req(init: { origin?: string; fetchSite?: string; forwardedHost?: string; url?: string }) {
  const headers = new Headers();
  if (init.origin !== undefined) headers.set("Origin", init.origin);
  if (init.fetchSite !== undefined) headers.set("Sec-Fetch-Site", init.fetchSite);
  if (init.forwardedHost !== undefined) headers.set("X-Forwarded-Host", init.forwardedHost);
  return new Request(init.url ?? `${ORIGIN}/api/logout`, { method: "POST", headers });
}

test("allows a request whose Origin is the request URL origin", () => {
  expect(isSameOrigin(req({ origin: ORIGIN }), BASE)).toBe(true);
});

test("allows a request with no Origin, as browsers send for same-origin forms", () => {
  expect(isSameOrigin(req({}), BASE)).toBe(true);
});

test("rejects a cross-site Origin", () => {
  expect(isSameOrigin(req({ origin: "https://evil.example" }), BASE)).toBe(false);
});

test("rejects sec-fetch-site: cross-site even when Origin matches", () => {
  expect(isSameOrigin(req({ origin: ORIGIN, fetchSite: "cross-site" }), BASE)).toBe(false);
});

test("accepts baseUrl as an origin when it differs from the request host", () => {
  expect(isSameOrigin(req({ origin: BASE }), BASE)).toBe(true);
  // Trailing slash is not an origin; must not slip through the baseUrl compare.
  expect(isSameOrigin(req({ origin: `${BASE}/` }), BASE)).toBe(false);
});

test("anchors on the forwarded host behind the reverse proxy", () => {
  // An attacker cannot borrow the real host by sending a forwarded Host header.
  expect(
    isSameOrigin(req({ origin: "https://evil.example", forwardedHost: "request-host.example" }), BASE),
  ).toBe(false);
  expect(isSameOrigin(req({ origin: ORIGIN, forwardedHost: "request-host.example" }), BASE)).toBe(
    true,
  );
});

test("takes the first entry of a comma-delimited forwarded host list", () => {
  const list = "request-host.example, internal:3000";
  expect(isSameOrigin(req({ origin: ORIGIN, forwardedHost: list }), BASE)).toBe(true);
  expect(isSameOrigin(req({ origin: "http://internal:3000", forwardedHost: list }), BASE)).toBe(
    false,
  );
});

test("falls back to the request URL when no Host header survives", () => {
  // A Request built in-process carries no Host (it is a forbidden header), which
  // is exactly the case that must not fail every request closed.
  expect(isSameOrigin(req({ origin: ORIGIN }), BASE)).toBe(true);
});

test("derives the scheme from the request URL when no proto is forwarded", () => {
  const http = req({ origin: "http://request-host.example", url: "http://request-host.example/api/logout" });
  expect(isSameOrigin(http, BASE)).toBe(true);
  expect(isSameOrigin(req({ origin: "https://request-host.example", url: "http://x.example/api/logout" }), BASE)).toBe(false);
});
