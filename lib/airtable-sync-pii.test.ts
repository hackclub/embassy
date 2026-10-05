import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  enabledMirrorTables,
  mirrorPiiEnabled,
  syncMirrorTable,
  type MirrorTableConfig,
} from "./airtable-sync";

process.env.FEATURE_AIRTABLE = "true";
process.env.AIRTABLE_API_KEY = "key_test";
process.env.AIRTABLE_BASE_ID = "appTest";

type Call = { method: string; url: string; body?: unknown };

let calls: Call[] = [];
let airtableRows: Array<{ id: string; fields: Record<string, unknown> }> = [];
let baseTables: Array<{ id: string; name: string }> = [];
let rejectFields: string[] = [];
let realFetch: typeof fetch;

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

  it("reports the live value rather than defaulting silently", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    expect(mirrorPiiEnabled()).toBe(false);
    process.env.AIRTABLE_MIRROR_PII = "true";
    expect(mirrorPiiEnabled()).toBe(true);
    process.env.AIRTABLE_MIRROR_PII = "1";
    expect(mirrorPiiEnabled()).toBe(true);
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
    for (const c of users.withheld!) {
      expect(
        MIRROR_USERS_DECLARED,
        `${c} is withheld but was never a declared column`,
      ).toContain(c);
      expect(mirrored).not.toContain(c);
    }
    expect(users.withheld!).toContain("email");
  });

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
    expect(names).toContain("hackatimeHours");
  });
});

describe("syncMirrorTable clears already-mirrored PII when the flag is off", () => {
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
    expect(patch[0]!.role).toBe("PARTICIPANT");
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

    expect(result.clearedPiiCells).toBe(1);
    const patch = patchBodies();
    expect(patch[0]!["email"]).toBeNull();
    expect("displayName" in patch[0]!).toBe(false);
  });

  it("reads the withheld columns so it can tell clean from unreadable", async () => {
    airtableRows = [{ id: "recU1", fields: { id: "u1", role: "PARTICIPANT" } }];
    rejectFields = ["email", "displayName"];

    const result = await syncMirrorTable(withheldCfg);

    expect(result.error).toBeUndefined();
    expect(result.piiClearUnavailable).toBe(true);
    expect(result.clearedPiiCells).toBeUndefined();
    expect(result.unchanged).toBe(1);
    const reads = calls.filter((c) => c.method === "GET" && !c.url.includes("/meta/"));
    expect(reads.length).toBe(2);
  });

  it("does not touch a withheld cell on a row that is about to be pruned", async () => {
    airtableRows = [{ id: "recOld", fields: { id: "gone", role: "PARTICIPANT", email: FAKE_EMAIL } }];

    const result = await syncMirrorTable({ ...withheldCfg, pruneStale: true });

    expect(result.deleted).toBe(1);
    expect(result.clearedPiiCells).toBeUndefined();
    expect(patchBodies()).toHaveLength(0);
  });

  it("clears withheld cells on capped, never-pruned tables too", async () => {
    airtableRows = [
      { id: "recU1", fields: { id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL } },
      { id: "recOld", fields: { id: "u0", role: "PARTICIPANT", email: FAKE_EMAIL } },
    ];

    const result = await syncMirrorTable({ ...withheldCfg, pruneStale: false });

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

    const leaky: MirrorTableConfig = {
      ...withheldCfg,
      rows: async () => [{ id: "u1", role: "PARTICIPANT", email: FAKE_EMAIL }],
    };
    await syncMirrorTable(leaky);

    const payload = JSON.stringify(calls.filter((c) => c.method !== "GET").map((c) => c.body));
    expect(payload).not.toContain(FAKE_EMAIL);
  });
});