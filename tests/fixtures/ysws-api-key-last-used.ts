import assert from "node:assert/strict";
import { mock } from "bun:test";

const logged: { level: string; msg: string; err?: string; yswsId?: string }[] = [];
let updateFails = false;
let updates = 0;

mock.module("../../lib/logger", () => ({
  createLogger: () => ({
    warn: (fields: Record<string, unknown>, msg: string) => {
      logged.push({
        level: "warn",
        msg,
        err: fields.err as string,
        yswsId: fields.yswsId as string,
      });
    },
    error: () => {},
    info: () => {},
  }),
  default: { warn: () => {}, error: () => {}, info: () => {} },
}));

mock.module("../../auth", () => ({ auth: async () => null }));
mock.module("../../lib/prisma", () => ({
  prisma: {
    ySWS: {
      findMany: async () => [
        {
          id: "ysws_1",
          apiKeyHash: "hash",
          apiKeyExpiresAt: null,
          apiKeyScopes: ["orders:read", "orders:write"],
          apiKeyLastUsed: null,
          orgId: "org_1",
          org: { name: "Org", slug: "org" },
        },
      ],
      update: async () => {
        updates++;
        if (updateFails) throw new Error("deadlock detected");
        return {};
      },
    },
  },
}));
mock.module("../../lib/org", () => ({
  getCurrentUserWithRole: async () => null,
  hasRole: () => false,
  verifyApiKeyHash: async () => true,
  API_KEY_PREFIX_LEN: 8,
}));
mock.module("../../lib/bypass", () => ({
  isBypassUser: () => false,
  isAuthBypassEnabled: () => false,
}));
mock.module("../../lib/audit", () => ({ auditLog: async () => {} }));
mock.module("../../lib/request-id", () => ({
  getClientInfo: async () => ({ ip: "127.0.0.1", userAgent: "test" }),
}));

const { resolveAPIKeyContext } = await import("../../lib/ysws-context");

const req = () =>
  new Request("http://localhost/api/orders", {
    headers: { authorization: "Bearer wom_abcdefgh12345678" },
  });

updateFails = true;
const context = await resolveAPIKeyContext(req(), "orders:read");
assert.ok(context, "a failing bookkeeping write must not deny a valid key");
assert.equal(context!.yswsId, "ysws_1");
assert.equal(logged.length, 1, "the failure must be logged exactly once");
assert.equal(logged[0]!.msg, "api_key_last_used_write_failed");
assert.equal(logged[0]!.err, "deadlock detected");
assert.equal(logged[0]!.yswsId, "ysws_1");
assert.equal(updates, 1, "the write is still attempted");

updateFails = false;
const ok = await resolveAPIKeyContext(req(), "orders:read");
assert.ok(ok);
assert.equal(updates, 2);
assert.equal(logged.length, 1, "a successful write logs nothing");

console.log("apiKeyLastUsed checks passed");