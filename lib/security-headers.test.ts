import { describe, expect, it } from "bun:test";
import { contentSecurityPolicy } from "@/lib/security-headers";

describe("contentSecurityPolicy", () => {
  it("allows images served from the slack emoji cdn", () => {
    expect(contentSecurityPolicy("nonce", false)).toContain(
      "https://emoji.slack-edge.com",
    );
  });

  it("adds the configured image origin only when it is https", () => {
    const withOrigin = contentSecurityPolicy("nonce", false, {
      imageUrl: "https://assets.example.com/path",
    });
    expect(withOrigin).toContain("https://assets.example.com");

    const insecure = contentSecurityPolicy("nonce", false, {
      imageUrl: "http://assets.example.com",
    });
    expect(insecure).not.toContain("assets.example.com");
  });

  it("allows the analytics script origin only when one is configured", () => {
    const withAnalytics = contentSecurityPolicy("nonce", false, {
      analyticsScriptUrl: "https://plausible.io/js/pa-example.js",
    });
    expect(withAnalytics).toContain("script-src-elem 'self' 'nonce-nonce' https://plausible.io;");
    expect(withAnalytics).toMatch(/connect-src 'self' https:\/\/plausible\.io/);
    expect(contentSecurityPolicy("nonce", false)).not.toContain("plausible.io");
  });
});
