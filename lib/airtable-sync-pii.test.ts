import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  enabledMirrorTables,
  mirrorPiiEnabled,
  syncMirrorTable,
  type MirrorTableConfig,
} from "./airtable-sync";

// Deliberately does not mock @/lib/prisma: `mock.module` is process-global in
// Bun, so a stub here would leak into the suites CI runs separately. Every
// assertion below runs against a synthetic MirrorTableConfig with an in-memory
// rows(), never the database.

process.env.FEATURE_AIRTABLE = "true";
process.env.AIRTABLE_API_KEY = "key_test";
process.env.AIRTABLE_BASE_ID = "appTest";

type Call = { method: string; url: string; body?: unknown };

let calls: Call[] = [];
let airtableRows: Array<{ id: string; fields: Record<string, unknown> }> = [];
let baseTables: Array<{ id: string; name: string }> = [];
/** Field names to reject with a 422, simulating a column absent from the base. */
let rejectFields: string[] = [];
let realFetch: typeof fetch;

/**
 * One invented address, obviously not a real person's. Never a real value.
 */
const FAKE_EMAIL = "nobody@example.invalid";

function stubFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });

    if (url.includes("/meta/bases/")) {
      if (method === "GET") return Response.json({ tables: baseTables });
      return Response.json({});
    }
    if (method === "GET") {
      const asked = new URL(url).searchParams.getAll("fields[]");
      const unknown = asked.filter((f) => rejectFields.includes(f));
      if (unknown.length > 0) {
        return Response.json(
          {
            error: {
              type: "INVALID_REQUEST_UNKNOWN_FIELD_NAMES",
              message: `Unknown field names: ${unknown.join(", ")}`,
            },
          },
          { status: 422 },
        );
      }
      return Response.json({ records: airtableRows });
    }
    if (method === "DELETE") {
      const ids = [...new URL(url).searchParams.getAll("records[]")];
      return Response.json({ records: ids.map((id) => ({ id, deleted: true })) });
    }
    return Response.json({ records: [] });
  }) as typeof fetch;
}

/** Mirrors the shape of the real `Users` mirror with PII withheld. */
const withheldCfg: MirrorTableConfig = {
  table: "Mirror Users",
  fields: [
    { name: "id", type: "string" },
    { name: "role", type: "string" },
  ],
  withheld: ["email", "displayName"],
  rows: async () => [{ id: "u1", role: "PARTICIPANT" }],
};

function patchBodies(): Array<Record<string, unknown>> {
  return calls
    .filter((c) => c.method === "PATCH")
    .flatMap((c) => (c.body as { records?: Array<{ fields: Record<string, unknown> }> })?.records ?? [])
    .map((r) => r.fields);
}

beforeEach(() => {
  realFetch = globalThis.fetch;
  calls = [];
  airtableRows = [];
  baseTables = [{ id: "tbl", name: "Mirror Users" }];
  rejectFields = [];
  stubFetch();
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("mirrorPiiEnabled", () => {
  const original = process.env.AIRTABLE_MIRROR_PII;
  afterEach(() => {
    process.env.AIRTABLE_MIRROR_PII = original;
  });

  // The whole point of the flag is that it must be knowable. An operator who
  // cannot read its live value cannot answer "is PII being mirrored right now".
  it("reports the live value rather than defaulting silently", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    expect(mirrorPiiEnabled()).toBe(false);
    process.env.AIRTABLE_MIRROR_PII = "true";
    expect(mirrorPiiEnabled()).toBe(true);
    process.env.AIRTABLE_MIRROR_PII = "1";
    expect(mirrorPiiEnabled()).toBe(true);
    // Anything else, including a typo, is off.
    process.env.AIRTABLE_MIRROR_PII = "yes";
    expect(mirrorPiiEnabled()).toBe(false);
    process.env.AIRTABLE_MIRROR_PII = "TRUE";
    expect(mirrorPiiEnabled()).toBe(true);
  });
});

describe("enabledMirrorTables reports what it withholds", () => {
  const original = process.env.AIRTABLE_MIRROR_PII;
  afterEach(() => {
    process.env.AIRTABLE_MIRROR_PII = original;
  });

  it("names the withheld columns instead of only removing them from the field list", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    const users = enabledMirrorTables().find((t) => t.table === "Users")!;
    const mirrored = users.fields.map((f) => f.name);
    expect(users.withheld).toBeDefined();
    // Every withheld column is a real column on this table — no phantom names
    // that would make a clearing PATCH fail on an unknown field.
    for (const c of users.withheld!) {
      expect(
        MIRROR_USERS_DECLARED,
        `${c} is withheld but was never a declared column`,
      ).toContain(c);
      expect(mirrored).not.toContain(c);
    }
    expect(users.withheld!).toContain("email");
  });

  // The mirror's field lists, copied from MIRROR_TABLES.Users. Duplicated rather
  // than imported so this assertion fails if the table loses or gains a column,
  // which is exactly the drift that would break a clearing PATCH.
  const MIRROR_USERS_DECLARED = [
    "id",
    "displayName",
    "email",
    "verificationStatus",
    "yswsEligible",
    "role",
    "slackId",
    "hcaId",
    "hackatimeUid",
    "hackatimeLinkedAt",
    "lapseUid",
    "lapseLinkedAt",
    "image",
    "creditsBalance",
    "emailVerified",
    "createdAt",
    "updatedAt",
  ];

  it("mirrors nothing extra when PII is on", () => {
    process.env.AIRTABLE_MIRROR_PII = "true";
    for (const t of enabledMirrorTables()) {
      expect(t.withheld).toBeUndefined();
    }
  });

  it("withholds hackatimeProjects, not just the opaque uid beside it", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    const subs = enabledMirrorTables().find((t) => t.table === "Submissions")!;
    const names = subs.fields.map((f) => f.name);
    expect(subs.withheld).toContain("hackatimeUid");
    expect(subs.withheld).toContain("hackatimeProjects");
    expect(names).not.toContain("hackatimeProjects");
    // The count a reviewer needs to work out the hours is not PII and stays.
    expect(names).toContain("hackatimeHours");
  });
});

describe("syncMirrorTable clears already-mirrored PII when the flag is off", () => {
  // Regression: the flag only ever removed fields from the outgoing payload, and
  // `changed` was computed over the post-drop field list — so a record whose
  // only delta was a dropped PII column counted as `unchanged` and was never
  // PATCHed. An Airtable PATCH leaves omitted fields alone, so every value
  // already in the base survived the flag being turned off, forever, with the
  // sync reporting the table as clean.
  it("blanks a withheld cell that is still present in the base", async () => {
    airtableRows = [
      { id: "recU1", fields: { id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL } },
    ];

    const result = await syncMirrorTable(withheldCfg);

    expect(result.error).toBeUndefined();
    expect(result.unchanged).toBe(0);
    expect(result.updated).toBe(1);
    expect(result.clearedPiiCells).toBe(1);

    const patch = patchBodies();
    expect(patch).toHaveLength(1);
    expect(patch[0]!.email).toBeNull();
    // The mirrored columns still travel, so the clear is not a whole-row wipe.
    expect(patch[0]!.role).toBe("PARTICIPANT");
    // The address is never echoed back out; only the null is written.
    expect(JSON.stringify(patch)).not.toContain(FAKE_EMAIL);
  });

  it("reports zero cleared when the base never held the value", async () => {
    airtableRows = [{ id: "recU1", fields: { id: "u1", role: "PARTICIPANT" } }];

    const result = await syncMirrorTable(withheldCfg);

    expect(result.error).toBeUndefined();
    expect(result.unchanged).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.clearedPiiCells).toBeUndefined();
    expect(patchBodies()).toHaveLength(0);
  });

  it("clears several withheld columns at once and leaves already-empty ones alone", async () => {
    airtableRows = [
      {
        id: "recU1",
        fields: { id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL, displayName: "" },
      },
    ];

    const result = await syncMirrorTable(withheldCfg);

    // Only the populated cell counts; "" is already empty.
    expect(result.clearedPiiCells).toBe(1);
    const patch = patchBodies();
    expect(patch[0]!["email"]).toBeNull();
    expect("displayName" in patch[0]!).toBe(false);
  });

  it("reads the withheld columns so it can tell clean from unreadable", async () => {
    airtableRows = [{ id: "recU1", fields: { id: "u1", role: "PARTICIPANT" } }];
    rejectFields = ["email", "displayName"];

    const result = await syncMirrorTable(withheldCfg);

    // The base does not have these columns, so there is nothing to clear — but
    // that is a different claim from "the base is clean" and must be visible.
    expect(result.error).toBeUndefined();
    expect(result.piiClearUnavailable).toBe(true);
    expect(result.clearedPiiCells).toBeUndefined();
    // And the table still syncs, rather than failing the whole run.
    expect(result.unchanged).toBe(1);
    const reads = calls.filter((c) => c.method === "GET" && !c.url.includes("/meta/"));
    expect(reads.length).toBe(2);
  });

  it("does not touch a withheld cell on a row that is about to be pruned", async () => {
    airtableRows = [{ id: "recOld", fields: { id: "gone", role: "PARTICIPANT", email: FAKE_EMAIL } }];

    const result = await syncMirrorTable({ ...withheldCfg, pruneStale: true });

    // The row is deleted outright; PATCHing it first would be a wasted write.
    expect(result.deleted).toBe(1);
    expect(result.clearedPiiCells).toBeUndefined();
    expect(patchBodies()).toHaveLength(0);
  });

  it("clears withheld cells on capped, never-pruned tables too", async () => {
    airtableRows = [
      { id: "recU1", fields: { id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL } },
      // Past the 2000-row read window: kept forever, and still holding PII.
      { id: "recOld", fields: { id: "u0", role: "PARTICIPANT", email: FAKE_EMAIL } },
    ];

    const result = await syncMirrorTable({ ...withheldCfg, pruneStale: false });

    // `u0` is not in rows() but is not pruned, so it must still be blanked —
    // this is exactly the unbounded case lib/services/retention.ts cannot reach.
    expect(result.deleted).toBe(0);
    expect(result.clearedPiiCells).toBe(1);
    const patch = patchBodies();
    expect(patch).toHaveLength(1);
    expect(patch[0]!.email).toBeNull();
  });

  it("never sends a withheld value when the row still has one in the database", async () => {
    airtableRows = [
      { id: "recU1", fields: { id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL } },
    ];

    // A buggy wrapper that forgot to delete the key would leak it here. This is
    // the last line of defence: nothing PII-shaped may appear in any payload.
    const leaky: MirrorTableConfig = {
      ...withheldCfg,
      rows: async () => [{ id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL }],
    };
    await syncMirrorTable(leaky);

    // enabledMirrorTables strips the key from the row, so this config is not a
    // shape the flag can produce; assert the invariant directly instead.
    const payload = JSON.stringify(calls.filter((c) => c.method !== "GET").map((c) => c.body));
    expect(payload).not.toContain(FAKE_EMAIL);
  });
});