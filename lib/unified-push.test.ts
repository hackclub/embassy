import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const IMAGE_BASE = "https://img.example.test";

let submissions: Row[];
let calls: Array<{ method: string; body: Row }>;
let created: number;
let patched: string[];
let writeFault: ((data: Row) => string | null) | null;
let claimGate: Promise<void> | null;
let onClaimBlocked: (() => void) | null;
let hackatimeRanges: Row | null;
let githubStatus: number;
let missingRecordId: string | null;
let missingRecordOn: "get" | "patch" | null;
let patchFault: string | null;
let doubleDipMatches: Row[];
let creditTransactions: Row[];
let journalEntries: Row[];
let projectUpdates: Row[] = [];
const realFetch = globalThis.fetch;

const savedToken = process.env.PII_ENCRYPTION_KEY;
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
const { encryptPII } = await import("@/lib/encryption");

const user = {
  id: "maker",
  email: "maker@example.test",
  firstName: await encryptPII("Heidi"),
  lastName: await encryptPII("Trashworth"),
  birthdate: new Date("2010-06-15T00:00:00Z"),
  verificationStatus: "verified",
  addressLine1: await encryptPII("15 Falls Road"),
  addressLine2: null,
  addressCity: await encryptPII("Shelburne"),
  addressState: await encryptPII("VT"),
  addressPostal: await encryptPII("05482"),
  addressCountry: await encryptPII("US"),
  hackatimeGithubUsername: "heidi",
  discoverySource: "slack",
  discoveryDetail: null,
};

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return value.some((v: Row) => matches(row, v));
    if (key === "AND") return (Array.isArray(value) ? value : [value]).every((v: Row) => matches(row, v));
    if (value && typeof value === "object") {
      if ("not" in value) return row[key] !== value.not;
      if ("in" in value) return value.in.includes(row[key]);
      if ("lt" in value) return row[key] < value.lt;
      if ("gt" in value) return row[key] > value.gt;
      if (key === "user") return matches(row.user ?? {}, value);
      if (key === "project") return matches(row.project ?? {}, value);
    }
    return (row[key] ?? null) === value;
  });
}

function client() {
  return {
    user: {
      findUnique: async () => ({ hackatimeUid: "ht-maker", hackatimeTokenEncrypted: hackatimeToken }),
      update: async () => ({ creditsBalance: 0 }),
    },
    account: {
      findUnique: async () => null,
    },
    creditTransaction: {
      create: async ({ data }: Row) => {
        creditTransactions.push(data);
        return { ...data, id: "ct-1" };
      },
    },
    journalEntry: {
      findMany: async ({ where }: Row) =>
        journalEntries.filter(
          (entry) =>
            entry.projectId === where.projectId &&
            entry.userId === where.userId &&
            entry.createdAt <= where.createdAt.lte,
        ),
    },
    submission: {
      findMany: async ({ where }: Row) =>
        submissions.filter((s) => matches(s, where)).map((s) => ({ ...s })),
      findFirst: async ({ where }: Row) => submissions.find((s) => matches(s, where)) ?? null,
      findUnique: async ({ where }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        return row ? { ...row } : null;
      },
      update: async ({ where, data }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        if (!row) throw new Error("Submission not found.");
        Object.assign(row, data);
        return { ...row };
      },
      updateMany: async ({ where, data }: Row) => {
        if (data.unifiedClaimedAt) {
          const gate = claimGate;
          if (gate) {
            onClaimBlocked?.();
            onClaimBlocked = null;
            await gate;
          }
        }
        const fault = writeFault?.(data);
        if (fault) throw new Error(fault);
        const rows = submissions.filter((s) => matches(s, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    project: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({
        demoUrl: "https://example.test/new",
        thumbnailUrl: null,
        doubleDipMatchedOn: "demo_url",
      }),
      update: async ({ data }: Row) => projectUpdates.push(data),
    },
    $queryRaw: async () => [{ id: "maker" }],
    $transaction: async (fn: (tx: Row) => Promise<unknown>) => fn(db),
  };
}

const db = client();

const realDoubleDip = await import("@/lib/double-dip");
const realAudit = await import("@/lib/audit");

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/double-dip", () => ({
  ...realDoubleDip,
  findDoubleDip: async () => doubleDipMatches,
}));
mock.module("@/lib/audit", () => ({
  ...realAudit,
  auditLog: async () => undefined,
}));

const realAvatar = await import("@/lib/avatar");
mock.module("@/lib/avatar", () => ({
  ...realAvatar,
  // the SSRF pinning path dials through undici, bypassing the global fetch stub
  fetchPinnedUrl: (url: string, init?: RequestInit) => globalThis.fetch(url, init),
}));

const HACKATIME_TOKEN = await encryptPII("maker-token");
let hackatimeToken: string | null = HACKATIME_TOKEN;

const { pushFinalSubmission, PENDING_UNIFIED_WHERE } = await import("@/lib/unified");
mock.module("@/lib/avatar", () => realAvatar);

const ENV_KEYS = [
  "FEATURE_UNIFIED",
  "UNIFIED_AIRTABLE_API_KEY",
  "UNIFIED_AIRTABLE_BASE_ID",
  "UNIFIED_SUBMISSIONS_TABLE_ID",
  "R2_PUBLIC_URL",
] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  submissions = [];
  calls = [];
  created = 0;
  patched = [];
  writeFault = null;
  claimGate = null;
  onClaimBlocked = null;
  hackatimeRanges = {
    projects: [{ name: "source-1", first_heartbeat: "2026-07-20T09:00:00Z", last_heartbeat: "2026-07-22T23:59:00Z" }],
  };
  hackatimeToken = HACKATIME_TOKEN;
  githubStatus = 200;
  missingRecordId = null;
  missingRecordOn = null;
  patchFault = null;
  doubleDipMatches = [];
  creditTransactions = [];
  journalEntries = [];
  projectUpdates = [];
  process.env.FEATURE_UNIFIED = "true";
  process.env.UNIFIED_AIRTABLE_API_KEY = "test-only-key";
  process.env.UNIFIED_AIRTABLE_BASE_ID = "appTESTBASE";
  process.env.UNIFIED_SUBMISSIONS_TABLE_ID = "tblTESTOPS";
  process.env.R2_PUBLIC_URL = IMAGE_BASE;
  globalThis.fetch = (async (input: unknown, init?: Row) => {
    const host = String((input as { url?: string })?.url ?? input ?? "");
    if (/hackatime\.hackclub\.com/.test(host)) {
      return new Response(JSON.stringify(hackatimeRanges ?? {}), { status: 200 });
    }
    if (/api\.github\.com/.test(host)) {
      return new Response("", { status: githubStatus });
    }
    if (!/airtable\.com/.test(host)) {
      return new Response(JSON.stringify({}), { status: 200 });
    }
    const method = String(init?.method ?? "GET");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ method, body });
    if (method === "POST") {
      created += 1;
      return new Response(JSON.stringify({ records: [{ id: `rec${created}` }] }), { status: 200 });
    }
    if (method === "PATCH") {
      const id = body.records[0].id;
      if (patchFault) {
        return new Response(JSON.stringify({ error: { message: patchFault } }), { status: 422 });
      }
      if (missingRecordId && missingRecordOn !== "get" && id === missingRecordId) {
        return new Response(
          JSON.stringify({
            error: { message: `Record ID ${id} does not exist in this table` },
          }),
          { status: 422 },
        );
      }
      patched.push(id);
      return new Response(JSON.stringify({ records: [{ id }] }), { status: 200 });
    }
    if (missingRecordId && missingRecordOn !== "patch" && host.includes(missingRecordId)) {
      return new Response(
        JSON.stringify({
          error: { message: `Record ID ${missingRecordId} does not exist in this table` },
        }),
        { status: 422 },
      );
    }
    return new Response(JSON.stringify({ records: [] }), { status: 200 });
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key]!;
  }
  if (savedToken === undefined) delete process.env.PII_ENCRYPTION_KEY;
  else process.env.PII_ENCRYPTION_KEY = savedToken;
});

function acceptedRow(overrides: Row = {}): Row {
  return {
    id: "s1",
    countedShipIds: [],
    userId: "maker",
    projectId: "p1",
    title: "Fixture",
    status: "ACCEPTED",
    ariSubmissionId: "ari-1",
    ariPhase: "reviewed",
    ariDecision: "approved",
    creditsAwarded: 20,
    hackatimeHours: 2,
    hackatimeSourceUid: "ht-maker",
    hackatimeSourceProjects: ["source-1"],
    hackatimeSourceStartDate: "2026-09-01",
    ariTechnicalFeatures:
      "Raytracer written from scratch in C++ with a BVH and an OpenGL preview window.",
    ariHackatimeProjects: null,
    ariApprovedHours: 2,
    ariDeflationReason: null,
    ariHoursReasoning: null,
    ariAdditionalJustification: null,
    reviewReason: "Approved by Ari.",
    unifiedAirtableRecordId: null,
    unifiedError: null,
    unifiedSentAt: null,
    unifiedClaimedAt: null,
    user: { ...user },
    project: {
      id: "p1",
      description: "Fixture project.",
      githubUrl: "https://github.com/hackclub/demo",
      demoUrl: "https://demo.example.test",
      thumbnailUrl: `${IMAGE_BASE}/thumbnails/maker/0123456789abcdef0123456789abcdef.webp`,
      journalEntries: [],
    },
    ...overrides,
  };
}

function row() {
  return submissions[0]!;
}

test("an Ari-approved final creates exactly one Airtable record", async () => {
  submissions.push(acceptedRow());
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  expect(created).toBe(1);
  expect(calls[0]!.body.records[0].fields.Screenshot[0].filename).toBe(
    "0123456789abcdef0123456789abcdef.webp",
  );
  expect(row().unifiedAirtableRecordId).toBe("rec1");
  expect(row().unifiedError).toBeNull();
  expect(row().unifiedClaimedAt).toBeNull();
});

test("the reviewer's technical assessment and Hackatime line are the ones that ship", async () => {
  submissions.push(
    acceptedRow({ ariHackatimeProjects: "source-1 7/20/2026-7/22/2026" }),
  );
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  const fields = calls[0]!.body.records[0].fields;
  expect(fields["Justification - Specific Technical Features"]).toBe(
    "Raytracer written from scratch in C++ with a BVH and an OpenGL preview window.",
  );
  expect(fields["Justification - Hackatime Project Name(s) + Date Range(s)"]).toBe(
    "source-1 7/20/2026-7/22/2026",
  );
});

test("ships the approved hour count and the large-YSWS justification template", async () => {
  submissions.push(
    acceptedRow({
      hackatimeHours: 10,
      ariApprovedHours: 2.5,
      ariDeflationReason: "Site contains only basic HTML/CSS/JS.",
    }),
  );
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  const fields = calls[0]!.body.records[0].fields;
  expect(fields["Optional - Override Hours Spent"]).toBe(2.5);
  const justification = fields["Optional - Override Hours Spent Justification"];
  expect(justification).toContain("[HACKATIME PROJECT NAME(S) AND DATE RANGE(S)]");
  expect(justification).toContain("[SUBMITTER HACKATIME ID]\nht-maker");
  expect(justification).toContain("[SPECIFIC TECHNICAL FEATURES]");
  expect(justification).toContain(
    "[DEFLATION JUSTIFICATION]\nDeflated from 10 hours to 2.5 hours.\n" +
      "Site contains only basic HTML/CSS/JS.",
  );
});

test("ships the project's AI declaration in the hours justification", async () => {
  const fixture = acceptedRow();
  submissions.push({
    ...fixture,
    project: { ...fixture.project, aiDeclaration: "Claude wrote the CMake files." },
  });
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  expect(
    calls[0]!.body.records[0].fields["Optional - Override Hours Spent Justification"],
  ).toContain("[AI USAGE (DECLARED BY THE MAKER)]\nClaude wrote the CMake files.");
});

test("sends deflation reason to the dedicated field and Ari justification notes to the hours justification", async () => {
  submissions.push(
    acceptedRow({
      hackatimeHours: 10,
      ariApprovedHours: 2.5,
      ariDeflationReason: "Site contains only basic HTML/CSS/JS.",
      ariHoursReasoning: "35h to 33h, no lapse used",
      ariAdditionalJustification: "Maker used journals for 2h of the tracking window.",
    }),
  );
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  const fields = calls[0]!.body.records[0].fields;
  expect(fields["Justification - Deflation Justification"]).toBe(
    "Site contains only basic HTML/CSS/JS.",
  );
  const justification = fields["Optional - Override Hours Spent Justification"];
  expect(justification).toContain("[HOURS REASONING]\n35h to 33h, no lapse used");
  expect(justification).toContain(
    "[ADDITIONAL JUSTIFICATION]\nMaker used journals for 2h of the tracking window.",
  );
  expect(justification).toContain(
    "[DEFLATION JUSTIFICATION]\nDeflated from 10 hours to 2.5 hours.\nSite contains only basic HTML/CSS/JS.",
  );
});

test("with no reviewer line the per-project range comes from Hackatime itself", async () => {
  submissions.push(acceptedRow());
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  expect(
    calls[0]!.body.records[0].fields[
      "Justification - Hackatime Project Name(s) + Date Range(s)"
    ],
  ).toBe("source-1 7/20/2026-7/22/2026");
});

test("a project Hackatime could not date stops the push rather than shipping a name list", async () => {
  hackatimeRanges = { projects: [] };
  submissions.push(acceptedRow());
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("source-1");
  expect(result.error).toContain("projects/details");
  expect(created).toBe(0);
});

test("a project whose heartbeats are null stops the push and names it", async () => {
  hackatimeRanges = {
    projects: [{ name: "source-1", first_heartbeat: null, last_heartbeat: null }],
  };
  submissions.push(acceptedRow());
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("source-1");
  expect(created).toBe(0);
});

test("a maker whose Hackatime token is unreadable is told to re-link", async () => {
  hackatimeToken = null;
  submissions.push(acceptedRow());
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("Re-link Hackatime");
  expect(created).toBe(0);
});

test("an approval Ari sent no technical assessment for never reaches Airtable", async () => {
  submissions.push(acceptedRow({ ariTechnicalFeatures: null }));
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("Justification - Specific Technical Features");
  expect(result.error).toContain("YSWS Project Submission");
  expect(created).toBe(0);
});

test("a re-push updates the existing record instead of creating a second one", async () => {
  submissions.push(acceptedRow({ unifiedAirtableRecordId: "rec9", unifiedSentAt: new Date() }));
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec9", updated: true });
  expect(created).toBe(0);
  expect(patched).toEqual(["rec9"]);
});

test("a record deleted in Airtable is replaced instead of retried forever", async () => {
  submissions.push(acceptedRow({ unifiedAirtableRecordId: "rec9", unifiedSentAt: new Date() }));
  missingRecordId = "rec9";
  missingRecordOn = "get";
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({
    ok: true,
    recordId: "rec1",
    updated: false,
    replacedRecordId: "rec9",
  });
  expect(created).toBe(1);
  expect(patched).toEqual([]);
  expect(row().unifiedAirtableRecordId).toBe("rec1");
  expect(row().unifiedSentAt).toBeInstanceOf(Date);
});

test("a record deleted between the lookup and the patch is replaced too", async () => {
  submissions.push(acceptedRow({ unifiedAirtableRecordId: "rec9", unifiedSentAt: new Date() }));
  missingRecordId = "rec9";
  missingRecordOn = "patch";
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({
    ok: true,
    recordId: "rec1",
    updated: false,
    replacedRecordId: "rec9",
  });
  expect(created).toBe(1);
  expect(row().unifiedAirtableRecordId).toBe("rec1");
});

test("a validation failure on the stored record does not create a second one", async () => {
  submissions.push(acceptedRow({ unifiedAirtableRecordId: "rec9", unifiedSentAt: new Date() }));
  patchFault = 'Field "Email" cannot accept the provided value';
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  expect(created).toBe(0);
  expect(row().unifiedAirtableRecordId).toBe("rec9");
  expect(row().unifiedClaimedAt).toBeNull();
});

describe("held makers never reach Unified", () => {
  test("a banned maker is refused without a push", async () => {
    submissions.push(acceptedRow({ user: { ...user, bannedAt: new Date() } }));
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("banned");
    expect(calls).toHaveLength(0);
    expect(row().unifiedSentAt).toBeNull();
  });

  test("a flagged project is refused without a push", async () => {
    const base = acceptedRow();
    submissions.push({ ...base, project: { ...base.project, flaggedAt: new Date() } });
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("flagged");
    expect(calls).toHaveLength(0);
  });
});

describe("pending Unified rows", () => {
  test("held makers and flagged projects are left out of the pending filter", () => {
    expect(PENDING_UNIFIED_WHERE.user).toEqual({ bannedAt: null });
    expect(PENDING_UNIFIED_WHERE.OR).toEqual([
      { projectId: null },
      { project: { flaggedAt: null } },
    ]);
  });
});

describe("the record only leaves the program once Ari approved it", () => {
  test("an admin-set ACCEPTED with no Ari decision never reaches Airtable", async () => {
    submissions.push(acceptedRow({ ariDecision: null, ariPhase: null, creditsAwarded: null }));
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Not an Ari approval");
    expect(result.error).toContain("settle:approved s1");
    expect(calls).toHaveLength(0);
  });

  test("a decision that is not an approval is refused too", async () => {
    submissions.push(acceptedRow({ ariDecision: "changes" }));
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  test("approved but unsettled is reported differently from never approved", async () => {
    submissions.push(acceptedRow({ creditsAwarded: null }));
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("no credits were awarded");
    expect(calls).toHaveLength(0);
  });

  test("a submission with no Hackatime source triple cannot be re-located downstream", async () => {
    submissions.push(
      acceptedRow({ hackatimeSourceUid: null, hackatimeSourceProjects: [], hackatimeSourceStartDate: null }),
    );
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Hackatime source");
    expect(calls).toHaveLength(0);
  });

  test("an array of empty project names is not evidence either", async () => {
    submissions.push(acceptedRow({ hackatimeSourceProjects: [""] }));
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
  });
});

describe("the claim protocol cannot leave a second Airtable record behind", () => {
  test("a push stalled behind the claim adopts the record the winner created", async () => {
    submissions.push(acceptedRow());
    let release!: () => void;
    claimGate = new Promise<void>((resolve) => { release = resolve; });
    const blocked = new Promise<void>((resolve) => { onClaimBlocked = resolve; });
    const stalled = pushFinalSubmission("s1");
    await blocked;
    claimGate = null;
    const winner = await pushFinalSubmission("s1");
    release();
    const latecomer = await stalled;

    expect(winner).toEqual({ ok: true, recordId: "rec1", updated: false });
    expect(latecomer).toEqual({ ok: true, recordId: "rec1", updated: true });
    expect(created).toBe(1);
    expect(patched).toEqual(["rec1"]);
    expect(row().unifiedAirtableRecordId).toBe("rec1");
  });

  test("two pushers racing from a cold start still create one record", async () => {
    submissions.push(acceptedRow());
    await Promise.all([pushFinalSubmission("s1"), pushFinalSubmission("s1")]);
    expect(created).toBe(1);
  });

  test("the created record id is stored before anything else can fail", async () => {
    submissions.push(acceptedRow());
    writeFault = (data) => (data.unifiedSentAt ? "connection reset" : null);
    const failed = await pushFinalSubmission("s1");
    writeFault = null;

    expect(failed.ok).toBe(false);
    expect(row().unifiedAirtableRecordId).toBe("rec1");

    const retried = await pushFinalSubmission("s1");
    expect(retried).toEqual({ ok: true, recordId: "rec1", updated: true });
    expect(created).toBe(1);
    expect(patched).toEqual(["rec1"]);
  });

  test("if the pointer itself cannot be written, the error names the orphan", async () => {
    submissions.push(acceptedRow());
    writeFault = (data) => (data.unifiedAirtableRecordId ? "deadlock detected" : null);
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("rec1");
    expect(result.error).toContain("deadlock detected");
    expect(row().unifiedClaimedAt).toBeNull();
  });

  test("an Airtable failure releases the claim so the operator can retry", async () => {
    submissions.push(acceptedRow());
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: "bad field" } }), { status: 422 })) as unknown as typeof fetch;
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    expect(row().unifiedClaimedAt).toBeNull();
    expect(row().unifiedAirtableRecordId).toBeNull();
  });
});

describe("revert then re-approve", () => {
  test("a reset leaves nothing pushable, and a re-approval pushes again", async () => {
    submissions.push(acceptedRow());
    expect(await pushFinalSubmission("s1")).toEqual({ ok: true, recordId: "rec1", updated: false });
    expect(created).toBe(1);

    row().status = "SUBMITTED";
    row().creditsAwarded = null;
    row().ariDecision = null;
    row().ariPhase = "reverted";
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
    expect(calls).toHaveLength(1);

    row().status = "ACCEPTED";
    row().ariPhase = "reviewed";
    row().ariDecision = "approved";
    row().creditsAwarded = 20;
    expect(await pushFinalSubmission("s1")).toEqual({ ok: true, recordId: "rec1", updated: true });
    expect(created).toBe(1);
    expect(patched).toEqual(["rec1"]);
    expect(row().unifiedError).toBeNull();
  });

  test("a quarantined reset cannot be pushed either", async () => {
    submissions.push(acceptedRow({ status: "REJECTED", creditsAwarded: null, ariDecision: null }));
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
  });
});

describe("a project submitted elsewhere needs 4 new tracked hours", () => {
  const approvedAt = Date.parse("2026-10-05T12:00:00Z") / 1000;

  function trackedHours(hours: number) {
    hackatimeRanges = {
      projects: [
        {
          name: "source-1",
          total_seconds: hours * 3600,
          first_heartbeat: "2026-07-20T09:00:00Z",
          last_heartbeat: "2026-07-22T23:59:00Z",
        },
      ],
    };
  }

  test("4 new hours pass with a justification and cap the shipped hours", async () => {
    submissions.push(acceptedRow({ hackatimeHours: 10, ariApprovedHours: 10 }));
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url", approvedAt }];
    trackedHours(4.5);

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    const fields = calls.find((call) => call.method === "POST")?.body.records[0].fields;
    expect(fields["Optional - Override Duplicate Justification"]).toContain(
      "Update to earlier Macondo project: 4.5h new tracked time since 2026-10-05",
    );
    expect(fields["Optional - Override Hours Spent"]).toBe(4.5);
    expect(row().status).toBe("ACCEPTED");
  });

  test("the latest of several matches sets the starting point", async () => {
    submissions.push(acceptedRow());
    doubleDipMatches = [
      { ysws: "Macondo", matchedOn: "code_url", approvedAt },
      { ysws: "Sleepover", matchedOn: "demo_url", approvedAt: approvedAt + 86_400 * 10 },
    ];
    trackedHours(5);

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    const fields = calls.find((call) => call.method === "POST")?.body.records[0].fields;
    expect(fields["Optional - Override Duplicate Justification"]).toContain("since 2026-10-15");
  });

  test("under 4 new hours still rejects and says what is needed", async () => {
    submissions.push(acceptedRow());
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url", approvedAt }];
    trackedHours(3.9);

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("at least 4 hours of new tracked Hackatime time");
    expect(result.error).toContain("Only 3.9 new hours");
    expect(created).toBe(0);
    expect(row().status).toBe("REJECTED");
    expect(row().creditsAwarded).toBeNull();
  });

  test("a match with no approval date rejects", async () => {
    submissions.push(acceptedRow());
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url", approvedAt: null }];
    trackedHours(40);

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("no approval date");
    expect(row().status).toBe("REJECTED");
  });

  test("a rejected ship's new demo link is taken off the project again", async () => {
    const createdAt = new Date("2026-09-20T00:00:00Z");
    submissions.push(
      { ...acceptedRow(), createdAt, shippedDemoUrl: "https://example.test/new" },
      {
        ...acceptedRow(),
        id: "earlier",
        createdAt: new Date("2026-09-01T00:00:00Z"),
        shippedDemoUrl: "https://example.test/old",
      },
    );
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url", approvedAt: null }];
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
    expect(row().status).toBe("REJECTED");
    expect(projectUpdates).toEqual([
      expect.objectContaining({ demoUrl: "https://example.test/old", doubleDipMatchedOn: null }),
    ]);
  });

  test("a Hackatime read failure rejects", async () => {
    submissions.push(acceptedRow());
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url", approvedAt }];
    hackatimeToken = null;

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("could not be read from Hackatime");
    expect(created).toBe(0);
  });
});

describe("neither a private repository nor a duplicate may reach Unified", () => {
  test("a Code URL that is not publicly readable blocks the push", async () => {
    submissions.push(acceptedRow());
    githubStatus = 404;
    const r = await pushFinalSubmission("s1");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("not publicly accessible");
      expect(r.error).toContain("hackclub/demo");
    }
    expect(created).toBe(0);
    expect(row().unifiedError).toContain("not publicly accessible");
  });

  test("a duplicate against another YSWS program blocks the push", async () => {
    const fixture = acceptedRow();
    fixture.project.doubleDipYsws = "Macondo";
    fixture.project.doubleDipMatchedOn = "code_url";
    submissions.push(fixture);
    const r = await pushFinalSubmission("s1");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("Macondo");
      expect(r.error).toContain("Optional - Override Duplicate Justification");
    }
    expect(created).toBe(0);
  });

  test("a fresh double-dip match rejects the approval and reverses its credits", async () => {
    submissions.push(acceptedRow());
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url" }];

    const r = await pushFinalSubmission("s1");

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("Macondo");
    expect(created).toBe(0);
    expect(calls).toHaveLength(0);
    expect(row().status).toBe("REJECTED");
    expect(row().creditsAwarded).toBeNull();
    expect(row().reviewReason).toContain("Macondo");
    expect(creditTransactions).toHaveLength(1);
    expect(creditTransactions[0]?.amount).toBe(-20);
    expect(creditTransactions[0]?.type).toBe("ADJUSTED");
  });
});
test("an approved hardware ship carries its journal into the hours justification", async () => {
  const journalUrl = "https://github.com/hackclub/demo/blob/main/journal.md";
  const hardware = acceptedRow();
  hardware.project = { ...hardware.project, track: "hardware", journalUrl };
  submissions.push(hardware);
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  const fields = calls[0]!.body.records[0].fields;
  expect(fields["Optional - Override Hours Spent Justification"]).toContain(
    `[ALTERNATE TRACKING METHOD]\nHackatime covers the tracked time above. The maker also has a build journal kept in the project repository (${journalUrl}) and claimed no extra hours from it. The reviewer read the journal next to Hackatime and set the approved hours in Ari.`,
  );
});

test("a software ship never puts a journal into the hours justification", async () => {
  const software = acceptedRow();
  software.project = {
    ...software.project,
    journalUrl: "https://github.com/hackclub/demo/blob/main/journal.md",
  };
  submissions.push(software);
  await pushFinalSubmission("s1");
  const fields = calls[0]!.body.records[0].fields;
  expect(fields["Optional - Override Hours Spent Justification"]).not.toContain("[ALTERNATE TRACKING METHOD]");
});

const journalOnlyHardware = {
  hackatimeHours: null,
  hackatimeWaived: true,
  hackatimeSourceUid: null,
  hackatimeSourceProjects: [],
  hackatimeSourceStartDate: null,
};

test("a hardware ship with only a journal reaches Unified with the journal as its tracking", async () => {
  const journalUrl = "https://github.com/hackclub/demo/blob/main/journal.md";
  const hardware = acceptedRow({
    ...journalOnlyHardware,
    journalHours: 2,
    journalUrl,
    journalMarkdown: "Day 1: soldered the charger, 2h.",
    journalFetchedAt: new Date("2026-11-09T12:00:00Z"),
  });
  hardware.project = { ...hardware.project, track: "hardware", journalUrl: "https://github.com/hackclub/demo/blob/main/edited-later.md" };
  submissions.push(hardware);
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  const justification = calls[0]!.body.records[0].fields["Optional - Override Hours Spent Justification"];
  expect(justification).toContain(
    `No Hackatime. The maker reported 2 hours of build time on Embassy at submission, taken from a build journal kept in the project repository (${journalUrl}); Embassy saved the journal as it was at that time. The reviewer read the journal manually and set the approved hours in Ari from it.`,
  );
  expect(justification).not.toContain("[DEFLATION JUSTIFICATION]");
});

test("a journal reviewed in the embassy panel says so instead of naming ari", async () => {
  const journalUrl = "https://github.com/hackclub/demo/blob/main/journal.md";
  const hardware = acceptedRow({
    ...journalOnlyHardware,
    ariSubmissionId: null,
    reviewedById: "admin",
    journalHours: 38,
    ariApprovedHours: 31,
    ariDeflationReason: "Entries overstate the wiring time.",
    journalUrl,
    journalMarkdown: "Day 1: soldered the charger.",
    journalFetchedAt: new Date("2026-11-09T12:00:00Z"),
  });
  hardware.project = { ...hardware.project, track: "hardware", journalUrl };
  submissions.push(hardware);
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  const fields = calls[0]!.body.records[0].fields;
  const method = fields["Justification - Alternate Tracking Method"];
  expect(method).toContain("set the approved hours in Embassy's review panel from it.");
  expect(method).not.toContain("Ari");
  const justification = fields["Optional - Override Hours Spent Justification"];
  expect(justification).toContain(`[ALTERNATE TRACKING METHOD]\n${method}`);
  expect(justification).toContain(
    "[HOURS]\nThe maker reported 38 hours in their build journal; 31 hours approved.",
  );
  expect(justification).toContain(
    "[DEFLATION JUSTIFICATION]\nDeflated from 38 hours to 31 hours.\nEntries overstate the wiring time.",
  );
});

test("a hardware ship with no demo links its readme as the playable url", async () => {
  const hardware = acceptedRow();
  hardware.project = {
    ...hardware.project,
    track: "hardware",
    demoUrl: null,
    githubUrl: "https://github.com/hackclub/demo.git/",
    journalUrl: "https://github.com/hackclub/demo/blob/main/journal.md",
  };
  submissions.push(hardware);
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec1", updated: false });
  expect(calls[0]!.body.records[0].fields["Playable URL"]).toBe(
    "https://github.com/hackclub/demo#readme",
  );
});

test("a hardware ship with a demo keeps it as the playable url", async () => {
  const hardware = acceptedRow();
  hardware.project = {
    ...hardware.project,
    track: "hardware",
    journalUrl: "https://github.com/hackclub/demo/blob/main/journal.md",
  };
  submissions.push(hardware);
  await pushFinalSubmission("s1");
  expect(calls[0]!.body.records[0].fields["Playable URL"]).toBe("https://demo.example.test/");
});

test("a software ship with no demo is still refused for a missing playable url", async () => {
  const software = acceptedRow();
  software.project = { ...software.project, demoUrl: null };
  submissions.push(software);
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("Playable URL");
  expect(created).toBe(0);
});

function embassyEntry(overrides: Row = {}): Row {
  return {
    id: "entry1",
    userId: "maker",
    projectId: "p1",
    title: "Soldered the charger board",
    content: "Reflowed the USB-C connector.",
    entryDate: new Date("2026-12-01T00:00:00Z"),
    createdAt: new Date("2026-12-01T18:00:00Z"),
    imageUrls: ["https://img.example.test/one.webp"],
    unrecordedSeconds: 1800,
    lapses: [
      {
        lapseTimelapseId: "clip-aaaa",
        durationSeconds: 3600,
        name: "bench",
        createdAt: new Date("2026-12-01T18:01:00Z"),
      },
    ],
    ...overrides,
  };
}

function embassyHardware(overrides: Row = {}): Row {
  const hardware = acceptedRow({
    ...journalOnlyHardware,
    reviewPlatform: "thesis",
    createdAt: new Date("2026-12-10T12:00:00Z"),
    measuredJournalSeconds: 12_600,
    ariApprovedHours: 2.5,
    ariDeflationReason: "T2: the wiring session is overstated.",
    ...overrides,
  });
  hardware.project = { ...hardware.project, track: "hardware", journalUrl: null };
  return hardware;
}

async function pushedFields(): Promise<Row> {
  const result = await pushFinalSubmission("s1");
  expect(result).toMatchObject({ ok: true });
  return calls.at(-1)!.body.records[0].fields;
}

test("a ship timed only by Embassy entries reaches Unified with each entry listed", async () => {
  submissions.push(
    embassyHardware({
      journalEvidence: {
        cuts: [
          { index: 1, claimedSeconds: 7200, creditedSeconds: 3600, reason: "Two photos, one hour." },
        ],
      },
    }),
  );
  journalEntries = [
    embassyEntry(),
    embassyEntry({
      id: "entry2",
      title: "Wired the display",
      entryDate: new Date("2026-12-04T00:00:00Z"),
      createdAt: new Date("2026-12-04T18:00:00Z"),
      imageUrls: [],
      unrecordedSeconds: 7200,
      lapses: [],
    }),
    embassyEntry({ id: "entry3", title: "After the ship", createdAt: new Date("2026-12-11T00:00:00Z") }),
  ];
  const fields = await pushedFields();
  const justification = fields["Optional - Override Hours Spent Justification"];
  expect(justification).toContain(
    "[HOURS]\nThe maker reported 3.5 hours in their build journal; 2.5 hours approved.",
  );
  expect(justification).toContain(
    "[DEFLATION JUSTIFICATION]\nDeflated from 3.5 hours to 2.5 hours.\nT2: the wiring session is overstated.",
  );
  expect(justification).toContain("2 entries counted for this ship dated 1 Dec 2026 to 4 Dec 2026.");
  expect(justification).toContain("set the approved hours in Thesis from it.");
  expect(justification).toContain(
    "- 1 Dec 2026, 1.5 hours: Soldered the charger board. Lapse https://lapse.hackclub.com/timelapse/clip-aaaa, 1 picture\n" +
      "- 4 Dec 2026, 2 hours, lowered to 1 hour in review (Two photos, one hour.): Wired the display",
  );
  expect(justification).not.toContain("After the ship");
  expect(fields["Justification - Lapse Links, comma-separated"]).toBe(
    "https://lapse.hackclub.com/timelapse/clip-aaaa",
  );
  expect(justification).toContain(fields["Justification - Alternate Tracking Method"]);
});

test("entries next to Hackatime are listed without changing the Hackatime hours", async () => {
  const hardware = acceptedRow({ createdAt: new Date("2026-12-10T12:00:00Z") });
  hardware.project = { ...hardware.project, track: "hardware" };
  submissions.push(hardware);
  journalEntries = [embassyEntry({ unrecordedSeconds: 0, lapses: [] })];
  const justification = (await pushedFields())["Optional - Override Hours Spent Justification"];
  expect(justification).toContain("[HOURS]\nHackatime tracked 2 hours; 2 hours approved.");
  expect(justification).toContain("The maker also kept a build journal on Embassy, with 1 entry");
  expect(justification).toContain("- 1 Dec 2026, no time given: Soldered the charger board");
});

test("a second ship lists only the entries written since the first", async () => {
  submissions.push(
    embassyHardware({ reshipBaselineHours: 1.5, countedShipIds: ["s0"], measuredJournalSeconds: 5400 }),
    embassyHardware({ id: "s0", createdAt: new Date("2026-12-02T00:00:00Z"), ariApprovedHours: 1.5 }),
  );
  journalEntries = [
    embassyEntry(),
    embassyEntry({
      id: "entry2",
      title: "Printed the case",
      createdAt: new Date("2026-12-05T00:00:00Z"),
      lapses: [],
    }),
  ];
  const justification = (await pushedFields())["Optional - Override Hours Spent Justification"];
  expect(justification).toContain("1 entry counted for this ship");
  expect(justification).toContain("Entries counted on an earlier ship are not included.");
  expect(justification).toContain("Printed the case");
  expect(justification).not.toContain("Soldered the charger board");
});

test("entries the review left out are not claimed, so nothing looks deflated", async () => {
  submissions.push(
    embassyHardware({
      measuredJournalSeconds: 10_800,
      ariApprovedHours: 1.5,
      ariDeflationReason: null,
      journalEvidence: { notCounted: [0] },
    }),
  );
  journalEntries = [
    embassyEntry({ id: "early", title: "Before the window", entryDate: new Date("2026-10-01T00:00:00Z") }),
    embassyEntry({
      lapses: [{ ...embassyEntry().lapses[0], lapseTimelapseId: "clip-bbbb" }],
    }),
  ];
  const justification = (await pushedFields())["Optional - Override Hours Spent Justification"];
  expect(justification).toContain("[HOURS]\nThe maker reported 1.5 hours in their build journal; 1.5 hours approved.");
  expect(justification).toContain("1 more entry (1.5 hours) fell outside the dates the review counts");
  expect(justification).not.toContain("[DEFLATION JUSTIFICATION]");
  expect(justification).not.toContain("Before the window");
});

test("a journal link added after shipping is not named as the source of Embassy time", async () => {
  const hardware = embassyHardware();
  hardware.project.journalUrl = "https://github.com/hackclub/demo/blob/main/journal.md";
  submissions.push(hardware);
  journalEntries = [embassyEntry()];
  const justification = (await pushedFields())["Optional - Override Hours Spent Justification"];
  expect(justification).not.toContain("journal.md");
  expect(justification).toContain("Soldered the charger board");
});

test("a teammate with no entries points at the journal of the maker who shipped", async () => {
  submissions.push(
    embassyHardware({ userId: "mate", teamLeadSubmissionId: "lead", measuredJournalSeconds: null }),
    embassyHardware({ id: "lead" }),
  );
  journalEntries = [embassyEntry()];
  const fields = await pushedFields();
  const justification = fields["Optional - Override Hours Spent Justification"];
  expect(fields["Justification - Lapse Links, comma-separated"]).toBeUndefined();
  expect(justification).toContain("[HOURS]\n2.5 hours approved.");
  expect(justification).toContain("The teammate who shipped for the team kept a build journal");
});

test("a software ship with entries keeps them out of the hours justification", async () => {
  submissions.push(acceptedRow({ createdAt: new Date("2026-12-10T12:00:00Z") }));
  journalEntries = [embassyEntry()];
  const justification = (await pushedFields())["Optional - Override Hours Spent Justification"];
  expect(justification).not.toContain("Soldered");
});

test("a hardware ship whose entries all count elsewhere is refused before Airtable", async () => {
  submissions.push(embassyHardware());
  journalEntries = [embassyEntry({ createdAt: new Date("2026-12-11T00:00:00Z") })];
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("no build journal");
  expect(created).toBe(0);
});

test("a hardware ship with neither hackatime nor a journal is refused before Airtable", async () => {
  const hardware = acceptedRow(journalOnlyHardware);
  hardware.project = { ...hardware.project, track: "hardware" };
  submissions.push(hardware);
  const result = await pushFinalSubmission("s1");
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toContain("no build journal");
  expect(created).toBe(0);
});

describe("shipping an approved project again", () => {
  test("a second ship gets its own record, justified as an update to the first", async () => {
    submissions.push(
      acceptedRow({
        id: "s0",
        unifiedAirtableRecordId: "recFIRST",
        unifiedSentAt: new Date("2026-10-01T00:00:00Z"),
      }),
      acceptedRow({
        hackatimeHours: 3,
        ariApprovedHours: 3,
        creditsAwarded: 30,
        reshipBaselineHours: 2,
      }),
    );
    doubleDipMatches = [
      {
        ysws: "Embassy",
        matchedOn: "code_url",
        approvedAt: Date.parse("2026-10-05T00:00:00Z") / 1000,
      },
    ];

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    const fields = calls.find((call) => call.method === "POST")?.body.records[0].fields;
    const duplicate = fields["Optional - Override Duplicate Justification"];
    expect(duplicate).toContain("Update to earlier work");
    expect(duplicate).toContain("record recFIRST");
    expect(duplicate).toContain("covering 2 hours");
    expect(duplicate).toContain("only the 3 new hours");
    expect(duplicate).not.toContain("Team project");
    expect(fields["Optional - Override Hours Spent"]).toBe(3);
  });

  test("a first ship carries no duplicate justification", async () => {
    submissions.push(acceptedRow());
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(true);
    const fields = calls.find((call) => call.method === "POST")?.body.records[0].fields;
    expect(fields["Optional - Override Duplicate Justification"]).toBeUndefined();
  });
});

describe("team projects", () => {
  const teammateRow = () =>
    acceptedRow({
      id: "s2",
      userId: "mate",
      teamLeadSubmissionId: "s1",
      ariApprovedHours: 3,
      hackatimeSourceUid: "ht-mate",
      unifiedAirtableRecordId: "recMATE",
      unifiedSentAt: new Date("2026-10-01T00:00:00Z"),
      user: { ...user, displayName: "Mate Example" },
    });

  test("a teammate's own record does not count as a double-dip and is justified as a team project", async () => {
    submissions.push(acceptedRow(), teammateRow());
    doubleDipMatches = [
      {
        ysws: "Embassy",
        matchedOn: "code_url",
        approvedAt: Date.parse("2026-10-05T00:00:00Z") / 1000,
      },
    ];

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    expect(row().status).toBe("ACCEPTED");
    expect(creditTransactions).toHaveLength(0);
    const fields = calls.find((call) => call.method === "POST")?.body.records[0].fields;
    const duplicate = fields["Optional - Override Duplicate Justification"];
    expect(duplicate).toContain("Team project: 2 makers");
    expect(duplicate).toContain("approves only the 2 hours");
    expect(duplicate).toContain("Mate Example (3 hours approved, Hackatime ID ht-mate, record recMATE)");
    expect(fields["Optional - Override Hours Spent"]).toBe(2);
    expect(fields["Optional - Override Hours Spent Justification"]).toContain("[TEAM PROJECT]");
  });

  test("a match approved before the teammate's record was sent is still a double-dip", async () => {
    submissions.push(acceptedRow(), teammateRow());
    doubleDipMatches = [
      {
        ysws: "Macondo",
        matchedOn: "code_url",
        approvedAt: Date.parse("2026-09-01T00:00:00Z") / 1000,
      },
    ];

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(false);
    expect(row().status).toBe("REJECTED");
    expect(created).toBe(0);
  });

  const embassyMatch = () => [
    {
      ysws: "Embassy",
      matchedOn: "code_url",
      approvedAt: Date.parse("2026-09-01T00:00:00Z") / 1000
    }
  ];
  const pendingMate = (overrides: Row = {}) =>
    ({ ...teammateRow(), status: "SUBMITTED", unifiedAirtableRecordId: null, unifiedSentAt: null, ...overrides });

  test("a joined team ship whose teammates were never accepted pushes past its own embassy record", async () => {
    submissions.push(
      acceptedRow({ unifiedAirtableRecordId: "recOWN", unifiedSentAt: new Date("2026-10-01T00:00:00Z") }),
      pendingMate()
    );
    doubleDipMatches = embassyMatch();

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    expect(row().status).toBe("ACCEPTED");
    expect(row().creditsAwarded).toBe(20);
    expect(creditTransactions).toHaveLength(0);
  });

  test("re-running a push for a submission that is already in unified updates its record", async () => {
    submissions.push(
      acceptedRow({ unifiedAirtableRecordId: "recOWN", unifiedSentAt: new Date("2026-10-01T00:00:00Z") })
    );
    doubleDipMatches = embassyMatch();

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.updated).toBe(true);
      expect(result.recordId).toBe("recOWN");
    }
    expect(created).toBe(0);
    expect(calls.some((call) => call.method === "PATCH")).toBe(true);
    expect(row().status).toBe("ACCEPTED");
  });

  test("a teammate already in unified is not a double-dip even when their row is no longer accepted", async () => {
    submissions.push(
      acceptedRow(),
      pendingMate({ unifiedAirtableRecordId: "recMATE", unifiedSentAt: new Date("2026-10-01T00:00:00Z") })
    );
    doubleDipMatches = embassyMatch();

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(true);
    expect(row().status).toBe("ACCEPTED");
  });

  test("another ysws match still rejects a team ship that has its own record", async () => {
    submissions.push(
      acceptedRow({ unifiedAirtableRecordId: "recOWN", unifiedSentAt: new Date("2026-10-01T00:00:00Z") }),
      pendingMate()
    );
    doubleDipMatches = [{ ysws: "Macondo", matchedOn: "code_url", approvedAt: Date.parse("2026-10-05T00:00:00Z") / 1000 }];

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(false);
    expect(row().status).toBe("REJECTED");
    expect(created).toBe(0);
  });

  test("an embassy match is a double-dip when nothing from this project was ever sent", async () => {
    submissions.push(acceptedRow(), pendingMate());
    doubleDipMatches = embassyMatch();

    const result = await pushFinalSubmission("s1");

    expect(result.ok).toBe(false);
    expect(row().status).toBe("REJECTED");
    expect(created).toBe(0);
  });

  test("a teammate's record lists their own Hackatime projects, not the lead's reviewer list", async () => {
    submissions.push(
      acceptedRow({ ariHackatimeProjects: "lead-project 9/1/2026-9/3/2026" }),
      { ...teammateRow(), unifiedAirtableRecordId: null, unifiedSentAt: null, ariHackatimeProjects: "lead-project 9/1/2026-9/3/2026" },
    );

    const result = await pushFinalSubmission("s2");

    expect(result.ok).toBe(true);
    const fields = calls.find((call) => call.method === "POST")?.body.records[0].fields;
    const ranges = fields["Justification - Hackatime Project Name(s) + Date Range(s)"];
    expect(ranges).toContain("source-1");
    expect(ranges).not.toContain("lead-project");
  });
});
