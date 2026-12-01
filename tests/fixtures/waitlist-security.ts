import assert from "node:assert/strict";
import { mock } from "bun:test";
let allowed = true;
let added: "added" | "exists" = "added";
let writes = 0;
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("../../lib/rate-limit", () => ({
  RATE_LIMITS: { waitlist: {} },
  rateLimit: async () => ({ allowed }),
}));
mock.module("../../lib/waitlist", () => ({ addWaitlistEmail: async () => { writes++; return added; } }));
const { joinWaitlistAction } = await import("../../app/actions/waitlist");
const form = new FormData();
form.set("email", "person@example.test");
const first = await joinWaitlistAction(undefined, form);
added = "exists";
assert.deepEqual(await joinWaitlistAction(undefined, form), first, "duplicate and new responses must match");
allowed = false;
const before = writes;
assert.ok((await joinWaitlistAction(undefined, form))?.error);
assert.equal(writes, before, "rate-limited requests must not write");
console.log("Waitlist checks passed");
