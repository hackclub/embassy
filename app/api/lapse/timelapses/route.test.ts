import { beforeEach, describe, expect, it, mock } from "bun:test";

let configured = false;
let user: { id: string } | null = { id: "u1" };
let listResult: unknown = { kind: "ok", timelapses: [] };
let attachedRows: {
  lapseTimelapseId: string;
  journalEntryId: string;
  journalEntry: { userId: string };
}[] = [];
let allowed = true;

mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed }),
  RATE_LIMITS: { auth: {} },
  createRateLimitResponse: () => new Response("slow down", { status: 429 }),
}));
mock.module("@/lib/active-user", () => ({ getActiveUser: async () => user }));
mock.module("@/lib/lapse", () => ({
  isLapseConfigured: () => configured,
  listOwnTimelapses: async () => listResult,
}));
mock.module("@/lib/prisma", () => ({
  prisma: { journalEntryLapse: { findMany: async () => attachedRows } },
}));

const { GET } = await import("./route");
const request = new Request("http://localhost:3000/api/lapse/timelapses");

beforeEach(() => {
  configured = false;
  user = { id: "u1" };
  listResult = { kind: "ok", timelapses: [] };
  attachedRows = [];
  allowed = true;
});

describe("GET /api/lapse/timelapses", () => {
  it("requires a signed-in maker", async () => {
    user = null;
    expect((await GET(request)).status).toBe(401);
  });

  it("reports the feature as off when Lapse is not configured", async () => {
    expect(await (await GET(request)).json()).toEqual({ configured: false });
  });

  it("reports a maker who has not linked Lapse", async () => {
    configured = true;
    listResult = { kind: "notLinked" };
    const body = await (await GET(request)).json();
    expect(body).toEqual({ configured: true, linked: false, timelapses: [] });
  });

  it("flags clips already attached and never returns tokens", async () => {
    configured = true;
    listResult = {
      kind: "ok",
      timelapses: [
        {
          id: "a",
          name: "One",
          durationSeconds: 60,
          thumbnailUrl: "https://x.test/a.jpg",
        },
        { id: "b", name: "Two", durationSeconds: 120 },
      ],
    };
    attachedRows = [
      {
        lapseTimelapseId: "a",
        journalEntryId: "e9",
        journalEntry: { userId: "u1" },
      },
    ];
    const body = await (await GET(request)).json();
    expect(
      body.timelapses.map((clip: { id: string; attached: boolean }) => [
        clip.id,
        clip.attached,
      ]),
    ).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(JSON.stringify(body)).not.toContain("accessToken");
  });

  it("only reveals the entry id for the caller's own entries", async () => {
    configured = true;
    listResult = {
      kind: "ok",
      timelapses: [
        { id: "a", name: "One", durationSeconds: 60 },
        { id: "b", name: "Two", durationSeconds: 60 },
      ],
    };
    attachedRows = [
      {
        lapseTimelapseId: "a",
        journalEntryId: "mine",
        journalEntry: { userId: "u1" },
      },
      {
        lapseTimelapseId: "b",
        journalEntryId: "theirs",
        journalEntry: { userId: "u2" },
      },
    ];
    const body = await (await GET(request)).json();
    expect(
      body.timelapses.map(
        (clip: { attached: boolean; attachedEntryId: string | null }) => [
          clip.attached,
          clip.attachedEntryId,
        ],
      ),
    ).toEqual([
      [true, "mine"],
      [true, null],
    ]);
  });

  it("is rate limited", async () => {
    allowed = false;
    expect((await GET(request)).status).toBe(429);
  });
});
