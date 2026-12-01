import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

const ranks: Record<string, number> = {
  PARTICIPANT: 0,
  ORGANIZER: 1,
  ADMIN: 2,
  SUPERADMIN: 3,
};

mock.module("@/lib/org", () => ({
  ROLE_RANK: ranks,
  hasRole: (role: string, minRole: string) =>
    (ranks[role] ?? -1) >= (ranks[minRole] ?? 0),
}));

const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
mock.module("@/lib/audit", () => ({ auditLog }));

let existingBanner: Row | null = null;
let existingProject: Row | null = null;
let updateManyCount = 1;

const createBanner = mock(async (args: { data: Row }) => ({
  id: "banner-1",
  ...args.data,
}));
const updateBanner = mock(async (args: { where: { id: string }; data: Row }) => ({
  id: args.where.id,
  ...args.data,
}));
const findBanner = mock(async (): Promise<Row | null> => existingBanner);
const removeBanner = mock(async () => ({ id: "banner-1" }));
const findProject = mock(async (): Promise<Row | null> => existingProject);
const updateManyProjects = mock(async (args: { where: Row; data: Row }) => {
  void args;
  return { count: updateManyCount };
});

mock.module("@/lib/prisma", () => ({
  prisma: {
    homeBanner: {
      create: createBanner,
      update: updateBanner,
      findUnique: findBanner,
      delete: removeBanner,
    },
    project: { findUnique: findProject, updateMany: updateManyProjects },
  },
}));

const service = await import("./homePage.service");

const admin = { id: "admin-1", role: "ADMIN" as const };
const participant = { id: "user-1", role: "PARTICIPANT" as const };

const validBanner = { title: "Shop restock", tone: "INFO" as const };

function auditActions(): unknown[] {
  return auditLog.mock.calls.map(
    ([params]) => (params as { action?: unknown }).action,
  );
}

beforeEach(() => {
  auditLog.mockClear();
  createBanner.mockClear();
  updateBanner.mockClear();
  findBanner.mockClear();
  removeBanner.mockClear();
  findProject.mockClear();
  updateManyProjects.mockClear();

  existingBanner = { title: "Old", isActive: true };
  existingProject = { title: "Glider", pinnedAt: null };
  updateManyCount = 1;
});

describe("createHomeBanner", () => {
  test("rejects a non-admin before touching the database", async () => {
    await expect(
      service.createHomeBanner(participant, validBanner),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(createBanner).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("stores blank optional fields as null and audits", async () => {
    await service.createHomeBanner(admin, {
      ...validBanner,
      body: "  ",
      linkUrl: "",
      linkLabel: "",
    });

    expect(createBanner.mock.calls[0]?.[0].data).toEqual({
      title: "Shop restock",
      body: null,
      tone: "INFO",
      linkUrl: null,
      linkLabel: null,
      isActive: true,
    });
    expect(auditActions()).toEqual(["HOME_BANNER_CREATED"]);
  });

  test("accepts https links and site paths", async () => {
    await service.createHomeBanner(admin, {
      ...validBanner,
      linkUrl: "https://example.com/news",
    });
    await service.createHomeBanner(admin, { ...validBanner, linkUrl: "/me/shop" });

    expect(createBanner).toHaveBeenCalledTimes(2);
  });

  test.each([
    "javascript:alert(1)",
    "//evil.example",
    "/\\evil.example",
    "/path\\evil.example",
    "http://example.com",
    "data:text/html,hi",
    "https://user:pass@example.com",
    "not a link",
  ])("rejects the link %s", async (linkUrl) => {
    await expect(
      service.createHomeBanner(admin, { ...validBanner, linkUrl }),
    ).rejects.toMatchObject({ code: "invalid" });

    expect(createBanner).not.toHaveBeenCalled();
  });

  test("rejects an unknown tone", async () => {
    await expect(
      service.createHomeBanner(admin, {
        title: "Shop restock",
        tone: "LOUD" as "INFO",
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  test("drops a link label that has no link", async () => {
    await service.createHomeBanner(admin, {
      ...validBanner,
      linkLabel: "Read more",
    });

    expect(createBanner.mock.calls[0]?.[0].data.linkLabel).toBeNull();
  });
});

describe("updateHomeBanner", () => {
  test("rejects a non-admin", async () => {
    await expect(
      service.updateHomeBanner(participant, "banner-1", validBanner),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(updateBanner).not.toHaveBeenCalled();
  });

  test("reports a banner that no longer exists", async () => {
    existingBanner = null;

    await expect(
      service.updateHomeBanner(admin, "banner-1", validBanner),
    ).rejects.toMatchObject({ code: "not_found" });

    expect(updateBanner).not.toHaveBeenCalled();
  });

  test("updates and audits", async () => {
    await service.updateHomeBanner(admin, "banner-1", {
      ...validBanner,
      isActive: false,
    });

    expect(updateBanner.mock.calls[0]?.[0].data.isActive).toBe(false);
    expect(auditActions()).toEqual(["HOME_BANNER_UPDATED"]);
  });
});

describe("deleteHomeBanner", () => {
  test("rejects a non-admin", async () => {
    await expect(
      service.deleteHomeBanner(participant, "banner-1"),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(removeBanner).not.toHaveBeenCalled();
  });

  test("deletes and audits", async () => {
    const result = await service.deleteHomeBanner(admin, "banner-1");

    expect(result).toEqual({ title: "Old" });
    expect(removeBanner).toHaveBeenCalledTimes(1);
    expect(auditActions()).toEqual(["HOME_BANNER_DELETED"]);
  });
});

describe("setProjectPinned", () => {
  test("rejects a non-admin before touching the database", async () => {
    await expect(
      service.setProjectPinned(participant, "project-1", true),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(findProject).not.toHaveBeenCalled();
    expect(updateManyProjects).not.toHaveBeenCalled();
  });

  test("reports a project that no longer exists", async () => {
    existingProject = null;

    await expect(
      service.setProjectPinned(admin, "project-1", true),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  test("pins an unpinned project and audits", async () => {
    const result = await service.setProjectPinned(admin, "project-1", true);

    expect(result).toEqual({ title: "Glider", isPinned: true, changed: true });
    const call = updateManyProjects.mock.calls[0]?.[0];
    expect(call?.where).toEqual({ id: "project-1", pinnedAt: null });
    expect(call?.data.pinnedAt).toBeInstanceOf(Date);
    expect(auditActions()).toEqual(["PROJECT_PIN_CHANGED"]);
  });

  test("unpins a pinned project", async () => {
    existingProject = { title: "Glider", pinnedAt: new Date() };

    const result = await service.setProjectPinned(admin, "project-1", false);

    expect(result.changed).toBe(true);
    expect(updateManyProjects.mock.calls[0]?.[0].data).toEqual({
      pinnedAt: null,
    });
  });

  test("repeating a pin changes nothing and writes no audit row", async () => {
    existingProject = { title: "Glider", pinnedAt: new Date() };

    const result = await service.setProjectPinned(admin, "project-1", true);

    expect(result).toEqual({ title: "Glider", isPinned: true, changed: false });
    expect(updateManyProjects).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("losing a race writes no audit row", async () => {
    updateManyCount = 0;

    const result = await service.setProjectPinned(admin, "project-1", true);

    expect(result.changed).toBe(false);
    expect(auditLog).not.toHaveBeenCalled();
  });
});
