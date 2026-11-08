import { beforeEach, describe, expect, it, mock } from "bun:test";

const realOrg = await import("@/lib/org");
mock.module("@/lib/org", () => ({
  ...realOrg,
  getCurrentUserWithRole: async () => ({ id: "u1", role: "PARTICIPANT" }),
}));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));

type StoredProject = { id: string; userId: string; createKey?: string };
const projects: StoredProject[] = [];

const findCreated = (where: { userId_createKey: { userId: string; createKey: string } }) =>
  projects.find(
    (row) =>
      row.userId === where.userId_createKey.userId &&
      row.createKey === where.userId_createKey.createKey
  ) ?? null;

const projectCreate = mock(async (args: { data: { userId: string; createKey?: string } }) => {
  const { userId, createKey } = args.data;
  // mirrors the (userId, createKey) unique index
  if (createKey && projects.some((row) => row.userId === userId && row.createKey === createKey)) {
    throw Object.assign(new Error("unique"), { code: "P2002" });
  }
  const row = { id: `p${projects.length + 1}`, userId, createKey };
  projects.push(row);
  return { id: row.id };
});

const transactionClient = {
  project: { create: projectCreate },
  projectMember: { create: async () => ({}) }
};

mock.module("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: async (args: { where: Parameters<typeof findCreated>[0] }) => findCreated(args.where) },
    $transaction: (callback: (client: typeof transactionClient) => unknown) =>
      callback(transactionClient)
  }
}));

const { createProjectAction } = await import("./me");

function projectForm(createKey?: string) {
  const formData = new FormData();
  formData.set("title", "Weather station");
  formData.set("track", "software");
  if (createKey) formData.set("createKey", createKey);
  return formData;
}

const firstKey = "6f1c2a52-6a4e-4f5e-9d47-0f4b8a1c9e21";
const secondKey = "9b8d3f10-2c55-4a77-8e0a-5d6c7b1e3f42";

beforeEach(() => {
  projects.length = 0;
  projectCreate.mockClear();
});

describe("createProjectAction", () => {
  it("returns the same project when one form is submitted again", async () => {
    const first = await createProjectAction(undefined, projectForm(firstKey));
    const again = await createProjectAction(undefined, projectForm(firstKey));

    expect(first).toEqual({ ok: "Project added.", savedId: "p1" });
    expect(again).toEqual({ ok: "Project added.", savedId: "p1" });
    expect(projects).toHaveLength(1);
  });

  it("returns the winner when concurrent submits race past the lookup", async () => {
    const results = await Promise.all([
      createProjectAction(undefined, projectForm(firstKey)),
      createProjectAction(undefined, projectForm(firstKey))
    ]);

    expect(projectCreate).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      { ok: "Project added.", savedId: "p1" },
      { ok: "Project added.", savedId: "p1" }
    ]);
    expect(projects).toHaveLength(1);
  });

  it("still creates separate projects from separate forms", async () => {
    await createProjectAction(undefined, projectForm(firstKey));
    await createProjectAction(undefined, projectForm(secondKey));
    await createProjectAction(undefined, projectForm());

    expect(projects.map((row) => row.id)).toEqual(["p1", "p2", "p3"]);
  });
});
