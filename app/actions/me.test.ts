import { beforeEach, describe, expect, it, mock } from "bun:test";

const realOrg = await import("@/lib/org");
const nextServer = await import("next/server");

mock.module("@/lib/org", () => ({
  ...realOrg,
  getCurrentUserWithRole: async () => ({ id: "u1", role: "PARTICIPANT" }),
}));
mock.module("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));
const expiredTags: string[] = [];
mock.module("next/cache", () => ({
  revalidatePath: () => {},
  revalidateTag: (tag: string) => expiredTags.push(tag),
}));

type StoredProject = {
  id: string;
  userId: string;
  createKey?: string;
  deletedAt?: Date | null;
  githubUrl?: string | null;
  submissions?: { status: string }[];
  zineUrl?: string | null;
};
const projects: StoredProject[] = [];
const claims: { projectId: string; name: string }[] = [];
const measuredProjectIds = new Set<string>();
const reviewingProjectIds = new Set<string>();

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

type ProjectWhere = { id: string; userId?: string; deletedAt?: null };

const findProject = (where: ProjectWhere) =>
  projects.find(
    (row) =>
      row.id === where.id &&
      (where.userId === undefined || row.userId === where.userId) &&
      (where.deletedAt !== null || !row.deletedAt)
  ) ?? null;

const transactionClient = {
  $queryRaw: async () => [],
  project: {
    create: projectCreate,
    findFirst: async (args: { where: ProjectWhere }) => findProject(args.where),
    update: async (args: { where: { id: string }; data: Partial<StoredProject> }) => {
      const row = projects.find((project) => project.id === args.where.id);
      if (!row) throw new Error("missing project");
      Object.assign(row, args.data);
      return row;
    }
  },
  projectMember: { create: async () => ({}), count: async () => 1, findUnique: async () => null },
  submission: {
    findFirst: async (args: { where: { projectId: string } }) =>
      reviewingProjectIds.has(args.where.projectId) ? { id: "s1" } : null
  },
  journalEntry: {
    findFirst: async (args: { where: { projectId: string } }) =>
      measuredProjectIds.has(args.where.projectId) ? { id: "j1" } : null
  },
  projectHackatimeClaim: {
    findMany: async () => [],
    deleteMany: async (args: { where: { projectId: string } }) => {
      const kept = claims.filter((claim) => claim.projectId !== args.where.projectId);
      const count = claims.length - kept.length;
      claims.splice(0, claims.length, ...kept);
      return { count };
    }
  }
};

mock.module("@/lib/prisma", () => ({
  prisma: {
    project: {
      findUnique: async (args: { where: Parameters<typeof findCreated>[0] }) => findCreated(args.where),
      findFirst: async (args: {
        where: { id: string };
        select: { submissions: { where: { status: { in: string[] } } } };
      }) => {
        const row = projects.find((project) => project.id === args.where.id);
        const wanted = args.select.submissions.where.status.in;
        return row
          ? {
              githubUrl: null,
              ...row,
              hackatimeProjects: [],
              submissions: (row.submissions ?? []).filter((ship) => wanted.includes(ship.status))
            }
          : null;
      }
    },
    projectMember: { count: async () => 1, findUnique: async () => null },
    $transaction: (callback: (client: typeof transactionClient) => unknown) =>
      callback(transactionClient)
  }
}));

mock.module("next/server", () => ({ ...nextServer, after: (task: () => unknown) => task() }));
mock.module("@/lib/services/firstStamps.service", () => ({ payFirstStamps: async () => 0 }));

const { createProjectAction, deleteProjectAction, updateProjectAction } = await import("./me");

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
  claims.length = 0;
  measuredProjectIds.clear();
  reviewingProjectIds.clear();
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


function deleteForm(projectId: string) {
  const formData = new FormData();
  formData.set("projectId", projectId);
  return formData;
}

describe("updateProjectAction", () => {
  const repo = "https://github.com/maker/station";

  function edit(githubUrl: string) {
    const formData = projectForm();
    formData.set("projectId", "p1");
    formData.set("githubUrl", githubUrl);
    return updateProjectAction(undefined, formData);
  }

  function store(status?: string) {
    projects.push({
      id: "p1",
      userId: "u1",
      githubUrl: repo,
      submissions: status ? [{ status }] : []
    });
  }

  for (const status of ["SUBMITTED", "FRAUD_REVIEW"]) {
    it(`keeps the code link while a ship is ${status}`, async () => {
      store(status);
      expect((await edit(""))?.error).toContain("Keep a code link");
      expect(projects[0]?.githubUrl).toBe(repo);
    });
  }

  for (const status of [undefined, "REJECTED"]) {
    it(`lets the link be emptied when the last ship is ${status ?? "missing"}`, async () => {
      store(status);
      expect(await edit("")).toEqual({ ok: "Project updated." });
    });
  }

  it("still locks an approved project", async () => {
    store("ACCEPTED");
    expect((await edit(repo))?.error).toContain("details are locked");
  });
});

describe("the zine link on a project save", () => {
  const base = "https://cdn.example.test";
  process.env.R2_PUBLIC_URL = base;
  const zine = `${base}/zines/u1/${"0".repeat(32)}.webp`;

  async function save(zineUrl?: string) {
    const formData = projectForm();
    formData.set("projectId", "p1");
    if (zineUrl !== undefined) formData.set("zineUrl", zineUrl);
    return updateProjectAction(undefined, formData);
  }

  beforeEach(() => {
    projects.push({ id: "p1", userId: "u1" });
  });

  it("stores an uploaded zine", async () => {
    await save(zine);
    expect(projects[0]!.zineUrl).toBe(zine);
  });

  it("keeps the zine when a stale tab saves without one", async () => {
    projects[0]!.zineUrl = zine;
    for (const stale of [undefined, "", "   "]) {
      expect((await save(stale))?.ok).toBe("Project updated.");
      expect(projects[0]!.zineUrl).toBe(zine);
    }
  });

  it("refuses a link that was not uploaded as a zine", async () => {
    for (const link of [
      "https://example.test/zine.pdf",
      `${base}/thumbnails/u1/${"0".repeat(32)}.webp`
    ]) {
      expect((await save(link))?.error).toBe("Upload your zine with the zine box.");
    }
    expect(projects[0]!.zineUrl).toBeUndefined();
  });
});

describe("deleteProjectAction", () => {
  beforeEach(() => {
    projects.push({ id: "p1", userId: "u1" }, { id: "p2", userId: "u1" });
    claims.push({ projectId: "p1", name: "weather" }, { projectId: "p2", name: "radio" });
  });

  it("hides the project but keeps the row", async () => {
    const result = await deleteProjectAction(deleteForm("p1"));

    expect(result).toEqual({ ok: "Project deleted." });
    expect(projects.map((row) => row.id)).toEqual(["p1", "p2"]);
    expect(projects[0]?.deletedAt).toBeInstanceOf(Date);
    expect(projects[1]?.deletedAt).toBeUndefined();
    // public profiles cache the project list under this tag
    expect(expiredTags).toContain("explore");
  });

  it("frees only the deleted project's hackatime names", async () => {
    await deleteProjectAction(deleteForm("p1"));

    expect(claims).toEqual([{ projectId: "p2", name: "radio" }]);
  });

  it("keeps a project that is in review", async () => {
    reviewingProjectIds.add("p1");
    const result = await deleteProjectAction(deleteForm("p1"));

    expect(result?.error).toContain("in review");
    expect(projects[0]?.deletedAt).toBeUndefined();
    expect(claims).toHaveLength(2);
  });

  it("treats an already deleted project as missing", async () => {
    await deleteProjectAction(deleteForm("p1"));
    const firstDeletedAt = projects[0]?.deletedAt;
    const again = await deleteProjectAction(deleteForm("p1"));

    expect(again).toEqual({ error: "Project not found." });
    expect(projects[0]?.deletedAt).toBe(firstDeletedAt);
  });

  it("will not delete someone else's project", async () => {
    projects.push({ id: "p3", userId: "u2" });

    const result = await deleteProjectAction(deleteForm("p3"));

    expect(result).toEqual({ error: "Project not found." });
    expect(projects[2]?.deletedAt).toBeUndefined();
  });

  it("keeps a project that already claimed hackatime time", async () => {
    measuredProjectIds.add("p1");

    const result = await deleteProjectAction(deleteForm("p1"));

    expect(result?.error).toMatch(/already claimed Hackatime time/);
    expect(projects[0]?.deletedAt).toBeUndefined();
    expect(claims).toHaveLength(2);
  });
});
