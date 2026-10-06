import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { enabledMirrorTables, syncMirrorTable, type MirrorTableConfig } from "./airtable-sync";

process.env.FEATURE_AIRTABLE = "true";
process.env.AIRTABLE_API_KEY = "key_test";
process.env.AIRTABLE_BASE_ID = "appTest";

type Call = { method: string; url: string; body?: unknown };
let calls: Call[] = [];
let airtableRows: Array<{ id: string; fields: Record<string, unknown> }> = [];
let realFetch: typeof fetch;

function stubFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });

    if (url.includes("/meta/bases/")) {
      return Response.json({ tables: [{ id: "tbl", name: "Things" }] });
    }
    if (method === "DELETE") {
      const ids = [...new URL(url).searchParams.getAll("records[]")];
      return Response.json({ records: ids.map((id) => ({ id, deleted: true })) });
    }
    if (method === "GET") {
      return Response.json({ records: airtableRows });
    }
    return Response.json({ records: [] });
  }) as typeof fetch;
}

const cfg: MirrorTableConfig = {
  table: "Things",
  fields: [
    { name: "id", type: "string" },
    { name: "name", type: "string" },
  ],
  rows: async () => [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
  ],
};

beforeEach(() => {
  realFetch = globalThis.fetch;
  calls = [];
  stubFetch();
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("syncMirrorTable", () => {
  it("creates new rows, updates changed ones and prunes stale ones", async () => {
    airtableRows = [
      { id: "recA", fields: { id: "a", name: "A" } },
      { id: "recB", fields: { id: "b", name: "OLD" } },
      { id: "recZ", fields: { id: "z", name: "Gone" } },
    ];
    const result = await syncMirrorTable(cfg);
    expect(result.error).toBeUndefined();
    expect(result.unchanged).toBe(1);
    expect(result.created).toBe(0);
    expect(result.updated).toBe(1);
    expect(result.deleted).toBe(1);
    const patch = calls.find((c) => c.method === "PATCH");
    const patched = (patch?.body as { records?: Array<{ id: string }> } | undefined)?.records ?? [];
    expect(patched[0]?.id).toBe("recB");
    const del = calls.find((c) => c.method === "DELETE");
    const ids = [...new URL(del!.url).searchParams.getAll("records[]")];
    expect(ids).toEqual(["recZ"]);
  });

  it("creates rows that do not exist in Airtable", async () => {
    airtableRows = [];
    const result = await syncMirrorTable(cfg);
    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);
    expect(result.deleted).toBe(0);
  });

  it("never prunes capped windows, only full reads", async () => {
    airtableRows = [{ id: "recZ", fields: { id: "z", name: "Gone" } }];
    const result = await syncMirrorTable({ ...cfg, pruneStale: false });
    expect(result.deleted).toBe(0);
  });

  it("never prunes when the source returned no rows (breaks can't wipe tables)", async () => {
    airtableRows = [{ id: "recA", fields: { id: "a", name: "A" } }];
    const result = await syncMirrorTable({ ...cfg, rows: async () => [] });
    expect(result.deleted).toBe(0);
  });

  it("refuses to create when a mirror row has no usable id, instead of duplicating", async () => {
    airtableRows = [
      { id: "recManual", fields: {} },
      { id: "recA", fields: { id: "a", name: "A" } },
    ];
    const result = await syncMirrorTable(cfg);
    expect(result.error).toMatch(/no usable id/i);
    expect(result.created).toBe(0);
    const posts = calls.filter((c) => c.method === "POST" && !c.url.includes("/meta/"));
    expect(posts.length).toBe(0);
  });

  it("reports errors instead of throwing", async () => {
    globalThis.fetch = (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch;
    const result = await syncMirrorTable(cfg);
    expect(result.error).toContain("Airtable 500");
  });
});

describe("enabledMirrorTables PII policy", () => {
  const original = process.env.AIRTABLE_MIRROR_PII;
  afterEach(() => {
    process.env.AIRTABLE_MIRROR_PII = original;
  });

  it("drops email/handle columns by default", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    const users = enabledMirrorTables().find((t) => t.table === "Users")!;
    const names = users.fields.map((f) => f.name);
    expect(names).not.toContain("email");
    expect(names).not.toContain("displayName");
    expect(names).toContain("role");
  });

  it("keeps email and the community handle when opted in, but never a legal name", () => {
    process.env.AIRTABLE_MIRROR_PII = "true";
    const users = enabledMirrorTables().find((t) => t.table === "Users")!;
    const names = users.fields.map((f) => f.name);
    expect(names).toContain("email");
    expect(names).toContain("displayName");
    for (const legal of ["name", "firstName", "lastName"]) {
      expect(names).not.toContain(legal);
    }
  });

  it("preserves pruneStale:false when rebuilding for the no-PII path", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    const tables = enabledMirrorTables();
    for (const name of [
      "Credit Transactions",
      "Order Events",
      "Email Deliveries",
      "Journal Entries",
    ]) {
      const table = tables.find((t) => t.table === name);
      expect(table).toBeDefined();
      expect(table!.pruneStale).toBe(false);
    }
  });

  it("keeps pruneStale:false when PII mirroring is on too", () => {
    process.env.AIRTABLE_MIRROR_PII = "true";
    const tables = enabledMirrorTables();
    for (const name of ["Credit Transactions", "Journal Entries"]) {
      expect(tables.find((t) => t.table === name)!.pruneStale).toBe(false);
    }
  });

  it("drops every known PII column when mirroring is off", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    const mustDrop: Record<string, string[]> = {
      Users: ["email", "displayName", "slackId", "hcaId", "hackatimeUid"],
      Orders: ["recipientName", "recipientEmail"],
      "Shop Orders": ["user"],
      Submissions: ["user", "noteForReviewer", "reviewedBy", "hackatimeUid"],
      "Credit Transactions": ["user", "description"],
      "Order Events": ["description"],
      Shipments: ["recipientEmail"],
      "Email Deliveries": ["recipientEmail", "errorMessage"],
      Projects: ["user"],
      "Journal Entries": ["user"],
      Recipients: ["email", "name"],
      "Org Members": ["user"],
    };
    const tables = enabledMirrorTables();
    for (const [table, columns] of Object.entries(mustDrop)) {
      const cfg = tables.find((t) => t.table === table);
      expect(cfg, `missing table ${table}`).toBeDefined();
      const present = columns.filter((c) =>
        cfg!.fields.some((f) => f.name === c),
      );
      expect(present, `${table} still mirrors ${present.join(", ")}`).toEqual([]);
    }
  });
});

describe("Airtable rate-limit backoff", () => {
  const calls: Call[] = [];
  let realFetch: typeof fetch;

  beforeEach(() => {
    calls.length = 0;
    realFetch = globalThis.fetch;
    let seen = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("/meta/bases/")) {
        return Response.json({ tables: [{ id: "tbl", name: "Things" }] });
      }
      if (seen < 3) {
        seen++;
        return Response.json(
          { error: { message: "Rate limit exceeded" } },
          { status: 429 },
        );
      }
      return Response.json({ records: [] });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("retries a 429 and then succeeds", async () => {
    const result = await syncMirrorTable(cfg);
    expect(result.error).toBeUndefined();
    expect(result.created).toBe(2);
    const reads = calls.filter((c) => c.method === "GET" && !c.url.includes("/meta/"));
    expect(reads.length).toBeGreaterThanOrEqual(3);
  });

  it("gives up on a 4xx that will never succeed", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: (init?.method ?? "GET").toUpperCase(), url });
      if (url.includes("/meta/bases/")) {
        return Response.json({ tables: [{ id: "tbl", name: "Things" }] });
      }
      return Response.json({ error: { message: "Bad request" } }, { status: 400 });
    }) as typeof fetch;

    const result = await syncMirrorTable(cfg);
    expect(result.error).toBeTruthy();
    const reads = calls.filter((c) => c.method === "GET" && !c.url.includes("/meta/"));
    expect(reads.length).toBe(1);
  });
});
