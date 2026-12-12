import { beforeEach, describe, expect, it, mock } from "bun:test";

const currentUser = mock<() => Promise<{ id: string; role: string } | null>>(
  async () => ({ id: "admin-1", role: "ADMIN" }),
);
const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({
  ...realOrg,
  getCurrentUserWithRole: currentUser,
}));
const audit = mock<(...args: unknown[]) => Promise<void>>(
  async () => undefined,
);
const realAudit = await import("@/lib/audit");
mock.module("@/lib/audit", () => ({ ...realAudit, auditLog: audit }));
const userFindUnique = mock<(args?: unknown) => Promise<{ id: string } | null>>(
  async () => ({ id: "u1" }),
);
mock.module("@/lib/prisma", () => ({
  prisma: { user: { findUnique: userFindUnique } },
}));
const loadUserLedger = mock<
  (userId: string, canViewNames: boolean) => Promise<unknown[]>
>(async () => []);
mock.module("@/lib/services/userLedger.service", () => ({ loadUserLedger }));
const realViewerNames = await import("@/lib/viewerNames");
mock.module("@/lib/viewerNames", () => ({
  ...realViewerNames,
  slackNamesFor: async () => new Map<string, string>(),
}));

const { GET } = await import("./route");

function call() {
  return GET(new Request("http://localhost/admin/users/u1/ledger"), {
    params: Promise.resolve({ id: "u1" }),
  });
}

beforeEach(() => {
  currentUser.mockImplementation(async () => ({
    id: "admin-1",
    role: "ADMIN",
  }));
  userFindUnique.mockImplementation(async () => ({ id: "u1" }));
  for (const fn of [audit, loadUserLedger]) fn.mockClear();
});

describe("ledger export route", () => {
  it("refuses a participant", async () => {
    currentUser.mockImplementation(async () => ({ id: "x", role: "USER" }));
    const response = await call();
    expect(response.status).toBe(403);
    expect(loadUserLedger).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("refuses a signed-out visitor", async () => {
    currentUser.mockImplementation(async () => null);
    const response = await call();
    expect(response.status).toBe(403);
    expect(loadUserLedger).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown user", async () => {
    userFindUnique.mockImplementation(async () => null);
    const response = await call();
    expect(response.status).toBe(404);
    expect(loadUserLedger).not.toHaveBeenCalled();
  });

  it("exports a csv and audits it, without real names for an admin", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/text\/csv/);
    expect(response.headers.get("Content-Disposition")).toMatch(
      /stamp_ledger_u1_/,
    );
    expect(loadUserLedger).toHaveBeenCalledWith("u1", false);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("lets a superadmin load real names", async () => {
    currentUser.mockImplementation(async () => ({
      id: "root",
      role: "SUPERADMIN",
    }));
    await call();
    expect(loadUserLedger).toHaveBeenCalledWith("u1", true);
  });
});
