import { describe, expect, it } from "bun:test";
import { redactTelemetry, redactTelemetryUrl } from "./sentry-redaction";

describe("telemetry redaction", () => {
  it("strips credentials, every query value and fragments from absolute/relative URLs", () => {
    for (const url of [
      "https://user:password@example.test/recipient/short-secret?code=code-secret#fragment-secret",
      "//user:password@example.test/track/short-secret?anything=code-secret#fragment-secret",
      "/%72ecipient/short%2Dsecret?code=code-secret",
      "https://example.test/track%2Fshort-secret?code=code-secret",
    ]) {
      const result = redactTelemetryUrl(url);
      for (const secret of ["user", "password", "short", "code-secret", "fragment-secret"]) expect(result).not.toContain(secret);
    }
    expect(redactTelemetryUrl("/admin/orders?page=2")).toBe("/admin/orders");
    expect(redactTelemetryUrl("https://example.test/admin/orders?page=2")).toBe("https://example.test/admin/orders");
  });

  it("redacts nested payloads and URLs across all event fields without mutating input", () => {
    const input = {
      request: { url: "/track/secret-link", data: "unstructured private body", query_string: "code=private-code", cookies: "session=private-cookie", headers: { AUTHORIZATION: "Bearer private-bearer", "X-Forwarded-For": "192.0.2.1", Referer: "https://u:p@example.test/recipient/secret-link" } },
      user: { id: "user-id", email: "personal@example.test", username: "private-name", ip_address: "192.0.2.1" },
      exception: { values: [{ type: "Error", value: "GET /recipient/secret-link failed for personal@example.test", stacktrace: { frames: [{ filename: "https://example.test/track/secret-link", vars: { name: "private-name", addressLine1: "private-street" } }] } }] },
      extra: { recipients: [{ email: "personal@example.test", dateOfBirth: "2000-01-01", emergencyContact: "private-contact" }], payload: "private-payload", arguments: ["private-console-argument"], "db.statement": "INSERT INTO names VALUES ('private-person')" },
      contexts: { trace: { data: { "http.url": "https://u:p@example.test/track/secret-link?x=private-query", "http.request.body": "private-body" } } },
      breadcrumbs: [{ data: { from: "/track/secret-link", to: "/recipient/secret-link" } }],
      spans: [{ description: "GET /track/secret-link", data: { token: "private-token", status: 200, cached: false } }],
    };
    const before = JSON.stringify(input);
    const result = redactTelemetry(input);
    const text = JSON.stringify(result);
    for (const secret of ["secret-link", "private-", "personal@", "2000-01-01", "192.0.2.1", "u:p@", "unstructured"]) expect(text).not.toContain(secret);
    expect(result.spans[0]!.data.status).toBe(200);
    expect(result.spans[0]!.data.cached).toBe(false);
    expect(result.exception.values[0]!.type).toBe("Error");
    expect(result.user.id).toBe("user-id");
    expect(JSON.stringify(input)).toBe(before);
  });

  it("redacts arbitrary relative URL queries in free text and standalone spans", () => {
    const result = redactTelemetry({
      description: "GET /api/check?arbitrary=private-query#private-fragment failed",
      transaction: "GET /recipient/short-secret",
      data: { "url.path": "/track/short-secret", "url.query": "arbitrary=private-query" },
    });
    expect(JSON.stringify(result)).not.toContain("private-");
    expect(JSON.stringify(result)).not.toContain("short-secret");
    expect(result.description).toContain("/api/check");
  });

  it("redacts embedded credentials, encoded URLs, and handles cycles safely", () => {
    const data: Record<string, unknown> = {
      message: `Failure https://user:pass@example.test/track/opaque-token?code=secret; Bearer abc.def.ghi wom_secretkey ${"a".repeat(64)}`,
      encoded: "https%3A%2F%2Fuser%3Apass%40example.test%2Frecipient%2Fopaque-token%3Fcode%3Dsecret",
      form: "token=opaque-token&name=private-person",
    };
    data.self = data;
    const result = JSON.stringify(redactTelemetry(data));
    for (const secret of ["opaque-token", "user:pass", "abc.def.ghi", "wom_secretkey", "a".repeat(64), "private-person"]) expect(result).not.toContain(secret);
    expect(result).toContain("[REDACTED]");
  });
});
