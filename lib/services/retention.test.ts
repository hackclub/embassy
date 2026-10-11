import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { OrderTransition } from "@/generated/prisma/enums";
import { isValidOrderTransition } from "./order.service";
import { RETENTION_PURGE_BATCH as SCRUB_BATCH, SCRUB_STATES } from "./retention";

const CHILD = `
import { mock } from "bun:test";
const { Prisma } = await import(process.env.RETENTION_PRISMA);
const calls = [];
const queries = [];
const prisma = {
  $queryRaw: async (parts, ...values) => {
    queries.push(Prisma.sql(parts, ...values));
    return [{ count: 2 }];
  },
  $disconnect: async () => {},
  auditLog: {
    count: async () => 7,
    deleteMany: async (args) => {
      calls.push({ model: "auditLog", limit: args.limit });
      const seen = calls.filter((c) => c.model === "auditLog").length;
      return { count: seen === 1 ? args.limit : 0 };
    },
  },
  emailDelivery: {
    count: async () => 9,
    deleteMany: async (args) => {
      calls.push({ model: "emailDelivery", limit: args.limit });
      return { count: 0 };
    },
  },
  passportOrder: {
    count: async (args) => {
      queries.push({ passportOrderCount: args });
      return 3;
    },
  },
};
mock.module("@/lib/prisma", () => ({ prisma }));

// Paths and mode travel in the environment: bun -e does not put the script
// name in argv, so positional arguments are off by one from the file case.
const servicePath = process.env.RETENTION_SERVICE;
const mode = process.env.RETENTION_MODE;
const retention = await import(servicePath);
let result;
try {
  result = mode === "preview" ? await retention.previewRetentionPurge() : await retention.runRetentionPurge();
} catch (e) {
  console.log(JSON.stringify({ calls, error: e instanceof Error ? e.message : String(e) }));
  process.exit(3);
}
console.log(JSON.stringify({
  calls,
  result,
  queries: queries.map((q) => q.passportOrderCount
    ? { passportOrderCount: q.passportOrderCount }
    : { sql: q.text, values: q.values }),
  scrubStates: retention.SCRUB_STATES,
  batch: retention.RETENTION_PURGE_BATCH,
  floor: retention.RETENTION_MIN_MONTHS,
}));
`;

const ROOT = join(import.meta.dir, "..", "..");

type RawQuery = { sql: string; values: unknown[] };
type CountQuery = { passportOrderCount: { where: { currentState: { in: string[] } } } };
type Query = RawQuery | CountQuery;

type PurgeResult = {
  auditPurged: number;
  emailPurged: number;
  recipientPiiScrubbed: number;
};

type Plan = {
  auditCutoff: string;
  emailCutoff: string;
  shipCutoff: string;
  auditEligible: number;
  emailEligible: number;
  scrubEligibleOrders: number;
};

type ChildReport = {
  code: number;
  stderr: string;
  raw?: string;
  error?: string;
  calls?: { model: string; limit: number }[];
  result?: PurgeResult & Plan;
  queries?: Query[];
  scrubStates?: string[];
  batch?: number;
  floor?: number;
};

async function run(mode: string, env: Record<string, string> = {}): Promise<ChildReport> {
  const child = Bun.spawn([process.execPath, "-e", CHILD], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
      REDIS_URL: "redis://127.0.0.1:1",
      RETENTION_SERVICE: join(import.meta.dir, "retention.ts"),
      RETENTION_PRISMA: join(ROOT, "generated", "prisma", "client.ts"),
      RETENTION_MODE: mode,
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const line = stdout.trim().split("\n").at(-1) ?? "";
  if (code !== 0 && code !== 3) return { code, stderr, raw: stdout };
  return { code, stderr, ...(JSON.parse(line) as Omit<ChildReport, "code" | "stderr">) };
}

function scrubStatement(out: ChildReport): RawQuery {
  const queries = (out.queries ?? []).filter((q): q is RawQuery => "sql" in q);
  expect(queries).toHaveLength(1);
  return queries[0]!;
}

function assertParses(sql: string) {
  let depth = 0;
  let lowest = 0;
  for (const ch of sql) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth < lowest) lowest = depth;
  }
  expect({ lowest, depth }).toEqual({ lowest: 0, depth: 0 });
  expect(sql).not.toMatch(/,\s*\)/);
  expect(sql).toMatch(/SELECT COUNT\(\*\)::integer AS count FROM \w+\s*$/);
}

const ALL_STATES = Object.values(OrderTransition);
const LIVE_STATES: OrderTransition[] = [
  OrderTransition.AWAITING_RECIPIENT_DETAILS,
  OrderTransition.RECIPIENT_DETAILS_RECEIVED,
  OrderTransition.DRAFTING,
  OrderTransition.DRAFT_READY,
  OrderTransition.SENT_TO_HQ,
  OrderTransition.RECEIVED_FROM_HQ,
  OrderTransition.SHIPPING,
];

describe("retention sweep safety", () => {
  it("refuses a sub-month window before touching anything", async () => {
    for (const name of ["RETENTION_AUDIT_MONTHS", "RETENTION_EMAIL_MONTHS", "RETENTION_RECIPIENT_PII_MONTHS"]) {
      const out = await run("apply", { [name]: "0.000001" });
      expect(out.code).toBe(3);
      expect(out.error).toContain("is below the 1-month floor");
      expect(out.error).toContain(name);
      expect(out.calls).toEqual([]);
    }
  });

  it("still accepts a one-month window", async () => {
    const out = await run("apply", { RETENTION_AUDIT_MONTHS: "1" });
    expect(out.error).toBeUndefined();
    expect(out.floor).toBe(1);
  });

  it("bounds every delete statement and keeps going past a full batch", async () => {
    const out = await run("apply");
    const result = out.result!;
    expect(out.batch).toBe(1000);
    expect(out.calls).toEqual([
      { model: "auditLog", limit: 1000 },
      { model: "auditLog", limit: 1000 },
      { model: "emailDelivery", limit: 1000 },
    ]);
    expect(result.auditPurged).toBe(1000);
    expect(result.emailPurged).toBe(0);
  });

  it("deletes nothing when previewing", async () => {
    const out = await run("preview");
    const result = out.result!;
    expect(out.calls).toEqual([]);
    expect(result.auditEligible).toBe(7);
    expect(result.emailEligible).toBe(9);
    expect(result.scrubEligibleOrders).toBe(3);
    const age = Date.now() - new Date(result.auditCutoff).getTime();
    expect(age).toBeGreaterThan(300 * 24 * 60 * 60 * 1000);
    expect(age).toBeLessThan(400 * 24 * 60 * 60 * 1000);
  });
});

describe("the scrub states have one definition and no gaps", () => {
  it("the scrub statement is syntactically whole", async () => {
    assertParses(scrubStatement(await run("apply")).sql);
  });

  it("the scrub statement binds the list rather than repeating it as literals", async () => {
    const out = await run("apply");
    const { sql, values } = scrubStatement(out);
    expect(sql).not.toMatch(/'(DELIVERED|CANCELLED|ERROR)'/);
    expect(sql).toContain('"currentState" IN ($1,$2,$3)');
    expect(sql).toContain("LIMIT $5");
    expect(values[4]).toBe(SCRUB_BATCH);
    expect(values.slice(0, 3)).toEqual(SCRUB_STATES);
    expect(typeof values[3]).toBe("string");
    expect(new Date(values[3] as string).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("the preview count asks about the same states the scrub touches", async () => {
    const out = await run("preview");
    const counts = (out.queries ?? []).filter((q): q is CountQuery => "passportOrderCount" in q);
    expect(counts).toHaveLength(1);
    expect(counts[0]!.passportOrderCount.where.currentState.in).toEqual(SCRUB_STATES);
  });

  it("names only real enum members", () => {
    expect(new Set([...SCRUB_STATES, ...LIVE_STATES]).size).toBe(SCRUB_STATES.length + LIVE_STATES.length);
    for (const state of [...SCRUB_STATES, ...LIVE_STATES]) expect(ALL_STATES).toContain(state);
  });

  it("classifies every state of the enum exactly once, so a new one cannot arrive unclassified", () => {
    const classified = [...SCRUB_STATES, ...LIVE_STATES].sort();
    expect(classified).toEqual([...ALL_STATES].sort());
  });

  it("scrubs only states whose only way out is back to recipient details", () => {
    for (const state of SCRUB_STATES) {
      const leaves = ALL_STATES.filter((to) => isValidOrderTransition(state, to));
      const unexpected = leaves.filter((to) => to !== OrderTransition.RECIPIENT_DETAILS_RECEIVED);
      expect({ state, unexpected }).toEqual({ state, unexpected: [] });
    }
  });

  it("keeps every state the order machine can still move on out of the scrub", () => {
    for (const state of LIVE_STATES) {
      const leaves = ALL_STATES.filter((to) => isValidOrderTransition(state, to));
      expect({ state, moves: leaves.length > 0 }).toEqual({ state, moves: true });
    }
  });
});