import { expect, mock, test } from "bun:test";

const membership = {
  orgId: "wrong-org", role: "ORGANIZER", org: { name: "Wrong", slug: "wrong" },
  ysws: { id: "ysws", name: "Program", slug: "program", orgId: "actual-org", isActive: true,
    apiKeyDisplay: null, org: { name: "Actual", slug: "actual" }, _count: { orders: 0 } },
};
const ranks = ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"];
let role = "ORGANIZER";
mock.module("../../auth", () => ({ auth: async () => null }));
mock.module("../../lib/prisma", () => ({ prisma: {
  organizerYSWSMembership: { findFirst: async () => membership },
} }));
mock.module("../../lib/org", () => ({
  getCurrentUserWithRole: async () => ({ id: "organizer", role }),
  hasRole: (actual: string, required: string) => ranks.indexOf(actual) >= ranks.indexOf(required), verifyApiKeyHash: async () => false, API_KEY_PREFIX_LEN: 8,
}));
mock.module("../../lib/bypass", () => ({ isBypassUser: () => false, isAuthBypassEnabled: () => false }));
const { verifyYSWSAccess } = await import("../../lib/ysws-context");
test("rejects a membership whose org does not own its YSWS", async () => {
  expect(await verifyYSWSAccess("organizer", "ysws")).toBeNull();
});
test("returns the YSWS tenant for a consistent membership", async () => {
  membership.orgId = "actual-org";
  expect((await verifyYSWSAccess("organizer", "ysws"))?.orgId).toBe("actual-org");
});
test("rejects a stale membership once the user is demoted below organizer", async () => {
  role = "PARTICIPANT";
  expect(await verifyYSWSAccess("organizer", "ysws")).toBeNull();
});
