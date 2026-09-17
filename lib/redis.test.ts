import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { getClientIdentifier } from "./redis";

const original = process.env.TRUST_PROXY;

describe("getClientIdentifier", () => {
  beforeEach(() => {
    process.env.TRUST_PROXY = "true";
  });
  afterEach(() => {
    process.env.TRUST_PROXY = original;
  });

  it("keeps the same bucket when User-Agent changes", () => {
    const request = (agent: string) => new Request("https://x.test/api", {
      headers: { "x-forwarded-for": "192.0.2.1", "user-agent": agent },
    });
    expect(getClientIdentifier(request("browser-one"))).toBe(
      getClientIdentifier(request("browser-two")),
    );
  });

  it("uses the rightmost x-forwarded-for hop behind a trusted proxy", () => {
    const req = new Request("https://x.test/api", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8", "user-agent": "UA" },
    });
    expect(getClientIdentifier(req)).toStartWith("5.6.7.8:");
  });

  it("falls back to unknown behind a trusted proxy when XFF is missing", () => {
    expect(getClientIdentifier(new Request("https://x.test/api"))).toStartWith(
      "unknown:",
    );
  });

  it("ignores a client-supplied XFF entirely when no proxy is trusted", () => {
    process.env.TRUST_PROXY = "";
    const req = new Request("https://x.test/api", {
      headers: { "x-forwarded-for": "8.8.8.8", "user-agent": "UA" },
    });
    expect(getClientIdentifier(req)).toStartWith("unproxied:");
  });
});
