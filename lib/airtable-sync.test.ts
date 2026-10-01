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
      { id: "recA", fields: { id: "a", name: "A" } }, // unchanged
      { id: "recB", fields: { id: "b", name: "OLD" } }, // changed
      { id: "recZ", fields: { id: "z", name: "Gone" } }, // stale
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

  it("drops email/name columns by default", () => {
    process.env.AIRTABLE_MIRROR_PII = "";
    const users = enabledMirrorTables().find((t) => t.table === "Users")!;
    const names = users.fields.map((f) => f.name);
    expect(names).not.toContain("email");
    expect(names).not.toContain("name");
    expect(names).toContain("role"); // operational column kept
  });

  it("keeps PII columns when explicitly opted in", () => {
    process.env.AIRTABLE_MIRROR_PII = "true";
    const users = enabledMirrorTables().find((t) => t.table === "Users")!;
    const names = users.fields.map((f) => f.name);
    expect(names).toContain("email");
    expect(names).toContain("name");
  });
});
