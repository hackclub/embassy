import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

// In-memory doubles only, modelled on lib/submission-accounting.test.ts: never
// import the database, Redis, auth or a real Airtable client. What is covered
// here is the claim protocol and the eligibility gates on the money path -- the
// parts where a wrong answer creates a second Unified record or ships a record
// a spot-checker fines.
//
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const IMAGE_BASE = "https://img.example.test";

let submissions: Row[];
/** Airtable calls, in order. `created` counts the POSTs that reached the table. */
let calls: Array<{ method: string; body: Row }>;
let created: number;
let patched: string[];
/** Thrown by a matching `updateMany` call, to simulate a dying database. */
let writeFault: ((data: Row) => string | null) | null;
/** Awaited before any claim attempt, so a race can be staged deterministically. */
let claimGate: Promise<void> | null;
let onClaimBlocked: (() => void) | null;
const realFetch = globalThis.fetch;

const user = {
  id: "maker",
  email: "maker@example.test",
  firstName: "Heidi",
  lastName: "Trashworth",
  birthdate: new Date("2010-06-15T00:00:00Z"),
  verificationStatus: "verified",
  addressLine1: "15 Falls Road",
  addressLine2: null,
  addressCity: "Shelburne",
  addressState: "VT",
  addressPostal: "05482",
  addressCountry: "US",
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
      if (key === "user") return matches(row.user ?? {}, value);
      if (key === "project") return matches(row.project ?? {}, value);
    }
    return (row[key] ?? null) === value;
  });
}

// Only the two calls the push makes: a keyed read and a conditional write.
function client() {
  return {
    submission: {
      findUnique: async ({ where }: Row) => {
        const row = submissions.find((s) => matches(s, where));
        return row ? { ...row } : null;
      },
      updateMany: async ({ where, data }: Row) => {
        // A claim is the only write that sets a truthy unifiedClaimedAt; the
        // release path writes null and must not be gated.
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
  };
}

const db = client();

// Only the database is doubled. This file deliberately does NOT mock
// "@hackclub/ari", "@/lib/rate-limit" or "@/app/api/webhooks/ari/route": those
// mocks are process-global in Bun and lib/submission-accounting.test.ts drives
// the same webhook with its own doubles, so a second set here leaks into it and
// breaks its credit assertions. The reset/re-approve transition is therefore
// exercised through the exact row states the webhook writes (see the last
// describe block).
mock.module("@/lib/prisma", () => ({ prisma: db }));

const { pushFinalSubmission } = await import("@/lib/unified");

const ENV_KEYS = [
  "FEATURE_UNIFIED",
  "UNIFIED_AIRTABLE_API_KEY",
  "UNIFIED_AIRTABLE_BASE_ID",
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
  process.env.FEATURE_UNIFIED = "true";
  process.env.UNIFIED_AIRTABLE_API_KEY = "test-only-key";
  process.env.UNIFIED_AIRTABLE_BASE_ID = "appTESTBASE";
  process.env.R2_PUBLIC_URL = IMAGE_BASE;
  globalThis.fetch = (async (input: unknown, init?: Row) => {
    // The push now probes the Code URL for public accessibility before it
    // touches Airtable. That probe is a different concern and is not recorded
    // here, so `calls` keeps meaning "requests to Airtable" -- which is what
    // every assertion in this file is about, several of them positional.
    const host = String((input as { url?: string })?.url ?? input ?? "");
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
      patched.push(body.records[0].id);
      return new Response(JSON.stringify({ records: [{ id: body.records[0].id }] }), { status: 200 });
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
});

function acceptedRow(overrides: Row = {}): Row {
  return {
    id: "s1",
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
  // The attachment is named after the stored object, so the downstream
  // still-image check reads ".webp" instead of trusting a hardcoded "png".
  expect(calls[0]!.body.records[0].fields.Screenshot[0].filename).toBe(
    "0123456789abcdef0123456789abcdef.webp",
  );
  expect(row().unifiedAirtableRecordId).toBe("rec1");
  expect(row().unifiedError).toBeNull();
  expect(row().unifiedClaimedAt).toBeNull();
});

test("a re-push updates the existing record instead of creating a second one", async () => {
  submissions.push(acceptedRow({ unifiedAirtableRecordId: "rec9", unifiedSentAt: new Date() }));
  const result = await pushFinalSubmission("s1");
  expect(result).toEqual({ ok: true, recordId: "rec9", updated: true });
  expect(created).toBe(0);
  expect(patched).toEqual(["rec9"]);
});

describe("the record only leaves the program once Ari approved it", () => {
  test("an admin-set ACCEPTED with no Ari decision never reaches Airtable", async () => {
    // setSubmissionStatusAction can write ACCEPTED directly (ariDecision null,
    // creditsAwarded null). That used to be enough to emit a record with blank
    // Override Hours -- Spot-Check verdict #8.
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
    // Different problems, different fixes: this one needs the award settled, not
    // a re-review.
    submissions.push(acceptedRow({ creditsAwarded: null }));
    const result = await pushFinalSubmission("s1");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("no credits were awarded");
    expect(calls).toHaveLength(0);
  });

  test("a submission with no Hackatime source triple cannot be re-located downstream", async () => {
    // Unified's published rejection for this is "Required evidence cannot be
    // located using the information you provided".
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
    // The leak this covers: the pusher's snapshot is read BEFORE the
    // compare-and-set, so a pusher whose CAS lands after a completed push used
    // to walk on with a stale null, POST a second record and overwrite the
    // pointer -- orphaning the first with no trace.
    submissions.push(acceptedRow());
    let release!: () => void;
    claimGate = new Promise<void>((resolve) => { release = resolve; });
    const blocked = new Promise<void>((resolve) => { onClaimBlocked = resolve; });
    const stalled = pushFinalSubmission("s1");
    await blocked;
    // The stalled pusher has now read a null pointer and is parked at its CAS.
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
    // Airtable has no idempotent create we can use (performUpsert is PATCH-only
    // and this table has no field that is unique per submission), so the pointer
    // is written the instant the POST returns. A crash from here on leaves a
    // recoverable pointer instead of a silent orphan.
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
    // Nothing can make this recoverable from our side -- the row is the only
    // record of the id -- so the refusal has to carry it.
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

// The reset/re-approve cycle, through the exact row states the webhook writes.
// The webhook applies both in ONE update inside ONE transaction
// (app/api/webhooks/ari/route.ts:51-56 for approval, :85-89 for the reset), so
// there is no window in which a row is ACCEPTED without an approval, and none in
// which a re-approval leaves the gate unsatisfied.
describe("revert then re-approve", () => {
  test("a reset leaves nothing pushable, and a re-approval pushes again", async () => {
    // Before: pushed and recorded rec1.
    submissions.push(acceptedRow());
    expect(await pushFinalSubmission("s1")).toEqual({ ok: true, recordId: "rec1", updated: false });
    expect(created).toBe(1);

    // review.reverted / review.requeued: status SUBMITTED, creditsAwarded null,
    // ariDecision null, ariPhase "reverted" (or quarantined to REJECTED).
    row().status = "SUBMITTED";
    row().creditsAwarded = null;
    row().ariDecision = null;
    row().ariPhase = "reverted";
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
    expect(calls).toHaveLength(1);

    // review.approved again: status ACCEPTED, ariPhase "reviewed", ariDecision
    // "approved", creditsAwarded set -- all in the same write.
    row().status = "ACCEPTED";
    row().ariPhase = "reviewed";
    row().ariDecision = "approved";
    row().creditsAwarded = 20;
    expect(await pushFinalSubmission("s1")).toEqual({ ok: true, recordId: "rec1", updated: true });
    // Same Airtable record, corrected. Not a second one: two records for one
    // project is the duplicate the downstream duplicate-override exists for.
    expect(created).toBe(1);
    expect(patched).toEqual(["rec1"]);
    expect(row().unifiedError).toBeNull();
  });

  test("a quarantined reset cannot be pushed either", async () => {
    submissions.push(acceptedRow({ status: "REJECTED", creditsAwarded: null, ariDecision: null }));
    expect((await pushFinalSubmission("s1")).ok).toBe(false);
  });
});

describe("neither a private repository nor a duplicate may reach Unified", () => {
  // A private repository reaches Unified as a record with no evidence behind it:
  // Ari records no commits for one, and spot-check #11 is "Code URL broken or
  // not publicly accessible".
  test("a Code URL that is not publicly readable blocks the push", async () => {
    submissions.push(acceptedRow());
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: unknown) => {
      const host = String((input as { url?: string })?.url ?? input ?? "");
      if (!/airtable\.com/.test(host)) return new Response("", { status: 404 });
      return new Response(JSON.stringify({ records: [{ id: "rec1" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      const r = await pushFinalSubmission("s1");
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain("not publicly accessible");
        // The operator has to be able to act on this without reading the source.
        expect(r.error).toContain("hackclub/demo");
      }
      // Nothing may reach Airtable, and the refusal must be visible to an admin.
      expect(created).toBe(0);
      expect(row().unifiedError).toContain("not publicly accessible");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  // Verdict #1 is Rejected, not "Needs Changes" -- the harshest outcome in the
  // spot-check table, and the one this gate exists to prevent.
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
});