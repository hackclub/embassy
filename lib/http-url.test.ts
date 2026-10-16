import { describe, expect, it } from "bun:test";
import { httpUrlSchema } from "./http-url";

function parse(value: string) {
  return httpUrlSchema.safeParse(value);
}

function ok(value: string): string {
  const result = parse(value);
  expect(result.success, `expected ${value} to be accepted`).toBe(true);
  if (!result.success) throw new Error("unreachable");
  return result.data;
}

function error(value: string): string {
  const result = parse(value);
  expect(result.success, `expected ${value} to be rejected`).toBe(false);
  if (result.success) throw new Error("unreachable");
  return result.error.issues[0]?.message ?? "";
}

describe("httpUrlSchema", () => {
  it("accepts an ordinary https link", () => {
    expect(ok("https://github.com/hackclub/embassy")).toBe(
      "https://github.com/hackclub/embassy",
    );
  });

  it("accepts an http link", () => {
    expect(ok("http://example.com")).toBe("http://example.com");
  });

  it("trims surrounding whitespace", () => {
    expect(ok("  https://example.com/x  ")).toBe("https://example.com/x");
  });

  it("lowercases the scheme so HTTPS in caps is accepted", () => {
    expect(ok("HTTPS://example.com")).toBe("https://example.com");
    expect(ok("Http://example.com")).toBe("http://example.com");
    expect(ok("hTTps://example.com")).toBe("https://example.com");
  });

  it("leaves the rest of the URL alone when lowering the scheme", () => {
    expect(ok("HTTPS://Example.COM/Path?Q=Value")).toBe(
      "HTTPS://Example.COM/Path?Q=Value".replace("HTTPS:", "https:"),
    );
  });

  it("keeps rejecting a non-http scheme in any case", () => {
    expect(error("FTP://example.com")).toBe("Only http(s) links are allowed");
    expect(error("javascript:alert(1)")).toBe("Only http(s) links are allowed");
    expect(error("data:text/html,hi")).toBe("Only http(s) links are allowed");
  });

  it("rejects a missing scheme", () => {
    expect(error("example.com")).toBe("Enter a valid URL (start with https://)");
  });

  it("still refuses credentials in the URL", () => {
    expect(error("https://user:pw@example.com")).toBe(
      "Remove the username:password@ from the URL",
    );
  });

  it("still refuses private and loopback hosts", () => {
    expect(error("http://localhost:3000")).toBe(
      "That address isn't reachable from the public internet",
    );
    expect(error("http://127.0.0.1")).toBe(
      "That address isn't reachable from the public internet",
    );
    expect(error("http://10.0.0.5")).toBe(
      "That address isn't reachable from the public internet",
    );
  });

  it("refuses a URL over the length cap", () => {
    const long = `https://example.com/${"a".repeat(500)}`;
    const result = parse(long);
    expect(result.success).toBe(false);
  });
});