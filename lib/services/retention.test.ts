import { describe, expect, it } from "bun:test";
import { join } from "node:path";

// `mock.module` is global in bun, so the mocked prisma has to live in its own
// process — the same reason tests/defensive-security.test.ts spawns a fixture
// child rather than mocking in-process. The program is passed with `-e` so this
// file stays the only new artefact.
//
// Three things are asserted, all without a database:
//   1. a sub-month RETENTION_*_MONTHS is refused BEFORE any statement runs,
//   2. no single DELETE is unbounded, and
//   3. the dry-run plan issues no DELETE at all.
const CHILD = `
import { mock } from "bun:test";
const calls = [];
const prisma = {
  $queryRaw: async () => [{ count: 2 }],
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
  passportOrder: { count: async () => 3 },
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
console.log(JSON.stringify({ calls, result, batch: retention.RETENTION_PURGE_BATCH, floor: retention.RETENTION_MIN_MONTHS }));
`;

const SERVICE = join(import.meta.dir, "retention.ts");

async function run(mode: string, env: Record<string, string> = {}) {
  const child = Bun.spawn([process.execPath, "-e", CHILD], {
    cwd: join(import.meta.dir, "..", ".."),
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
      REDIS_URL: "redis://127.0.0.1:1",
      RETENTION_SERVICE: SERVICE,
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
  return { code, stderr, ...(code === 0 || code === 3 ? JSON.parse(line) : { raw: stdout }) };
}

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
    expect(out.batch).toBe(1000);
    expect(out.calls).toEqual([
      { model: "auditLog", limit: 1000 },
      { model: "auditLog", limit: 1000 },
      { model: "emailDelivery", limit: 1000 },
    ]);
    // 1000 from the full batch plus 0 from the short one that ended the loop.
    expect(out.result.auditPurged).toBe(1000);
    expect(out.result.emailPurged).toBe(0);
  });

  it("deletes nothing when previewing", async () => {
    const out = await run("preview");
    expect(out.calls).toEqual([]);
    expect(out.result.auditEligible).toBe(7);
    expect(out.result.emailEligible).toBe(9);
    expect(out.result.scrubEligibleOrders).toBe(3);
    // The window defaults to 12 months, so the cutoff is a year back, not now.
    // A cutoff of "now" is exactly the typo this whole change guards against.
    const age = Date.now() - new Date(out.result.auditCutoff).getTime();
    expect(age).toBeGreaterThan(300 * 24 * 60 * 60 * 1000);
    expect(age).toBeLessThan(400 * 24 * 60 * 60 * 1000);
  });
});