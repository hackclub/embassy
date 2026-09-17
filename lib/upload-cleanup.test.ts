import { describe, expect, it } from "bun:test";
import { cleanupUnusedUploads, type CleanupDependencies } from "./upload-cleanup";

const now = new Date("2026-09-17T00:00:00Z");
const old = new Date("2026-09-01T00:00:00Z");
const key = (name: string) => `journals/user/${name}.webp`;
function harness(overrides: Partial<CleanupDependencies> = {}) {
  const removed: string[] = [];
  let referenceChecks = 0;
  const deps: CleanupDependencies = {
    list: async () => ({ objects: [
      { key: key("old"), lastModified: old, etag: "etag" },
      { key: key("referenced"), lastModified: old, etag: "etag" },
      { key: key("new"), lastModified: now, etag: "etag" },
      { key: "private/passport.pdf", lastModified: old, etag: "etag" },
      { key: key("unknown-date"), etag: "etag" },
    ], nextCursor: "next-page" }),
    isReferenced: async (value) => { referenceChecks++; return value === key("referenced"); },
    remove: async (object) => { removed.push(object.key); },
    ...overrides,
  };
  return { deps, removed, checks: () => referenceChecks };
}
describe("unused upload cleanup", () => {
  it("defaults to dry run and scans only an age-filtered bounded page", async () => {
    const h = harness();
    const result = await cleanupUnusedUploads(h.deps, { prefix: "journals", now });
    expect(result.candidates).toEqual([key("old")]);
    expect(result.nextCursor).toBe("next-page");
    expect(h.removed).toEqual([]); expect(h.checks()).toBe(2);
  });
  it("deletes only old unreferenced uploads when content writes are explicitly paused", async () => {
    const h = harness();
    await cleanupUnusedUploads(h.deps, { prefix: "journals", now, apply: true, writesPaused: true });
    expect(h.removed).toEqual([key("old")]);
  });
  it("refuses to apply without a maintenance window", async () => {
    const h = harness();
    await expect(cleanupUnusedUploads(h.deps, { prefix: "journals", now, apply: true })).rejects.toThrow("WRITES_MUST_BE_PAUSED");
    expect(h.removed).toEqual([]);
  });
  it("never deletes if reference checking fails", async () => {
    const h = harness({ isReferenced: async () => { throw new Error("database offline"); } });
    await expect(cleanupUnusedUploads(h.deps, { prefix: "journals", now, apply: true, writesPaused: true })).rejects.toThrow("database offline");
    expect(h.removed).toEqual([]);
  });
});
