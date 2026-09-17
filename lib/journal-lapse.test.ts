import { beforeEach, describe, expect, mock, test } from "bun:test";

// Lapse attachment is additive evidence on top of the journal save path:
// IDs are authoritative, the snapshot is a frozen review convenience.
const linked = { lapseUid: "lapse-user-1", accessToken: "test-only" };
let timelapses: Array<{ id: string; name: string }>;
let reachable: boolean;

function page(cursor?: string) {
  const start = cursor ? Number(cursor) : 0;
  const slice = timelapses.slice(start, start + 2);
  const next = start + 2 < timelapses.length ? String(start + 2) : null;
  return {
    timelapses: slice.map((t) => ({
      id: t.id,
      title: t.name,
      createdAt: 1_700_000_000_000,
      duration: 600,
      visibility: "PUBLIC",
      playbackUrl: `https://lapse.test/watch/${t.id}`,
      thumbnailUrl: `https://lapse.test/thumb/${t.id}.jpg`,
      hackatimeProject: "source",
    })),
    nextCursor: next,
  };
}

mock.module("@/lib/lapse", () => ({
  getLinkedAccount: async () => linked,
  fetchMyTimelapses: async (_token: string, opts?: { cursor?: string }) => {
    if (!reachable) return null;
    return page(opts?.cursor);
  },
}));
const { resolveLapseEvidence } = await import("./journal-lapse");

beforeEach(() => {
  reachable = true;
  timelapses = [
    { id: "lapse-a", name: "Morning build" },
    { id: "lapse-b", name: "Afternoon build" },
    { id: "lapse-c", name: "Evening build" },
  ];
});

describe("journal lapse attachments", () => {
  test("scrolling resolves selections across pages and freezes review URLs", async () => {
    const { evidence, resolvedAll } = await resolveLapseEvidence("maker", ["lapse-a", "lapse-c"]);
    expect(resolvedAll).toBe(true);
    expect(evidence.map((e) => e.id)).toEqual(["lapse-a", "lapse-c"]);
    expect(evidence[0]?.playbackUrl).toBe("https://lapse.test/watch/lapse-a");
    expect(evidence[0]?.thumbnailUrl).toContain("lapse-a");
  });

  test("a Lapse outage still saves IDs so reviewers can open public links", async () => {
    reachable = false;
    const { evidence, resolvedAll } = await resolveLapseEvidence("maker", ["lapse-a"]);
    expect(resolvedAll).toBe(false);
    expect(evidence).toEqual([]);
  });

  test("foreign or unknown IDs are never trusted as evidence", async () => {
    const { evidence, resolvedAll } = await resolveLapseEvidence("maker", ["someone-elses-lapse"]);
    expect(resolvedAll).toBe(false);
    expect(evidence).toEqual([]);
  });
});
