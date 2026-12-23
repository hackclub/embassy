import { beforeEach, expect, mock, test } from "bun:test";
import { createHmac } from "node:crypto";

type Row = { name: string; total_seconds: number; archived?: boolean };
type WindowRead = { kind: "ok"; rows: Row[] } | { kind: "expired" } | { kind: "unavailable" };

let storedUser: { id: string } | null = { id: "maker" };
let linkedAccount: { hackatimeUid: string; accessToken: string } | null = {
  hackatimeUid: "1",
  accessToken: "token"
};
let userQuery: unknown;
let userByQuery: ((where: Record<string, unknown>) => { id: string } | null) | null = null;
let windowReader: (start: string, end: string) => WindowRead = () => ({ kind: "ok", rows: [] });
const readWindows: string[] = [];
const archivedAsked: boolean[] = [];
type Range = { first: string; last: string };
type RangeRead =
  | { ok: true; ranges: Map<string, Range> }
  | { ok: false; error: string; found?: Map<string, Range> };
let rangeRead: RangeRead = { ok: true, ranges: new Map() };
const rangeReads: { names: string[]; start: string; end: string }[] = [];

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: async (query: unknown) => {
        userQuery = query;
        if (userByQuery) return userByQuery((query as { where: Record<string, unknown> }).where);
        return storedUser;
      }
    }
  }
}));
const redisKeys = new Map<string, { value: string; ttl: number }>();
let redisFails = false;
let quotaCount = 0;
mock.module("@/lib/redis", () => ({
  getClientIdentifier: () => "test:ip",
  redis: {
    eval: async () => {
      if (quotaCount === 0) throw new Error("no quota store in tests");
      return [quotaCount, 60_000];
    },
    set: async (key: string, value: string, _ex: "EX", ttl: number) => {
      if (redisFails) throw new Error("connection refused");
      if (redisKeys.has(key)) return null;
      redisKeys.set(key, { value, ttl });
      return "OK";
    }
  }
}));
function sumOf(rows: Row[], names: string[]): number {
  return rows
    .filter((row) => names.some((name) => name.toLowerCase() === row.name.toLowerCase()))
    .reduce((sum, row) => sum + row.total_seconds, 0);
}

mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => linkedAccount,
  readWindowProjectRows: async (
    _token: string,
    start: string,
    end: string,
    { includeArchived = false }: { includeArchived?: boolean } = {}
  ) => {
    readWindows.push(`${start}..${end}`);
    archivedAsked.push(includeArchived);
    return windowReader(start, end);
  },
  fetchProjectDateRanges: async (
    _token: string,
    _uid: string,
    names: string[],
    start: string,
    end: Date
  ) => {
    rangeReads.push({ names, start, end: end.toISOString() });
    return rangeRead;
  },
  sumClaimedSeconds: (rows: Row[], names: string[]) =>
    sumOf(rows.filter((row) => !row.archived), names),
  sumArchivedSeconds: (rows: Row[], names: string[]) =>
    sumOf(rows.filter((row) => row.archived), names)
}));

const { POST } = await import("@/app/api/thesis/hackatime/route");
const { resetThesisReplayCache } = await import("@/lib/thesis-hackatime");

const secret = "test-secret";

function setEnabled(enabled: boolean): void {
  process.env.FEATURE_THESIS = enabled ? "true" : "false";
  process.env.THESIS_URL = "http://localhost:9";
  process.env.THESIS_PROGRAM_ID = "program";
  process.env.THESIS_SIGNING_SECRET = secret;
  process.env.THESIS_WEBHOOK_SECRET = "webhook-secret";
}

function sign(body: string, timestamp: number): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

const goodPayload = {
  maker: { hackatime_id: "1" },
  projects: ["Alpha"],
  start: "2026-09-01",
  end: "2026-09-03"
};

async function post(
  payload: unknown,
  options: { timestamp?: number; signature?: string; rawBody?: string } = {}
): Promise<Response> {
  const body = options.rawBody ?? JSON.stringify(payload);
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  return POST(
    new Request("http://localhost/api/thesis/hackatime", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-ari-timestamp": String(timestamp),
        "x-ari-signature": options.signature ?? sign(body, timestamp)
      },
      body
    })
  );
}

beforeEach(() => {
  setEnabled(true);
  resetThesisReplayCache();
  delete process.env.REDIS_URL;
  redisKeys.clear();
  redisFails = false;
  quotaCount = 0;
  storedUser = { id: "maker" };
  linkedAccount = { hackatimeUid: "1", accessToken: "token" };
  windowReader = () => ({ kind: "ok", rows: [] });
  readWindows.length = 0;
  archivedAsked.length = 0;
  rangeReads.length = 0;
  rangeRead = { ok: true, ranges: new Map() };
  userQuery = undefined;
  userByQuery = null;
});

test("a good signature returns the project total over the window, with no days", async () => {
  windowReader = () => ({ kind: "ok", rows: [{ name: "alpha", total_seconds: 600 }] });
  const response = await post(goodPayload);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    state: "ok",
    projects: [
      { name: "Alpha", seconds: 600, days: null, ai_seconds: null }
    ]
  });
});

test("a bad signature is refused", async () => {
  const response = await post(goodPayload, { signature: "ab".repeat(32) });
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ error: "unauthorized" });
});

test("a caller over the request quota is refused before any body is read", async () => {
  quotaCount = 601;
  expect((await post(goodPayload)).status).toBe(429);
});

test("a valid signature with trailing garbage is refused", async () => {
  const body = JSON.stringify(goodPayload);
  const timestamp = Math.floor(Date.now() / 1000);
  const response = await post(goodPayload, { signature: `${sign(body, timestamp)}zz`, timestamp });
  expect(response.status).toBe(401);
});

test("stale and future timestamps are refused", async () => {
  const now = Math.floor(Date.now() / 1000);
  expect((await post(goodPayload, { timestamp: now - 400 })).status).toBe(401);
  expect((await post(goodPayload, { timestamp: now + 400 })).status).toBe(401);
});

test("a replayed signature is refused", async () => {
  const timestamp = Math.floor(Date.now() / 1000);
  expect((await post(goodPayload, { timestamp })).status).toBe(200);
  expect((await post(goodPayload, { timestamp })).status).toBe(401);
});

test("with redis set, a replay is refused even by a replica that never saw the signature", async () => {
  process.env.REDIS_URL = "redis://localhost:6379";
  const timestamp = Math.floor(Date.now() / 1000);
  expect((await post(goodPayload, { timestamp })).status).toBe(200);
  expect(redisKeys.size).toBe(1);
  expect([...redisKeys.values()][0]?.ttl).toBe(600);
  resetThesisReplayCache();
  expect((await post(goodPayload, { timestamp })).status).toBe(401);
});

test("with redis set, a different body is still accepted", async () => {
  process.env.REDIS_URL = "redis://localhost:6379";
  const timestamp = Math.floor(Date.now() / 1000);
  expect((await post(goodPayload, { timestamp })).status).toBe(200);
  expect((await post({ ...goodPayload, projects: ["Beta"] }, { timestamp })).status).toBe(200);
});

test("a redis outage falls back to this instance memory and still refuses a replay", async () => {
  process.env.REDIS_URL = "redis://localhost:6379";
  redisFails = true;
  const timestamp = Math.floor(Date.now() / 1000);
  expect((await post(goodPayload, { timestamp })).status).toBe(200);
  expect((await post(goodPayload, { timestamp })).status).toBe(401);
});

test("a bad signature never touches redis", async () => {
  process.env.REDIS_URL = "redis://localhost:6379";
  const timestamp = Math.floor(Date.now() / 1000);
  expect((await post(goodPayload, { timestamp, signature: "00".repeat(32) })).status).toBe(401);
  expect(redisKeys.size).toBe(0);
});

test("the route looks missing when thesis is disabled", async () => {
  setEnabled(false);
  const response = await post(goodPayload);
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("");
});

test("an unknown maker is reported without detail", async () => {
  storedUser = null;
  const response = await post(goodPayload);
  expect(await response.json()).toEqual({ state: "unknown_user", projects: [] });
});

test("a maker without a stored token is not linked", async () => {
  linkedAccount = null;
  const response = await post(goodPayload);
  expect(await response.json()).toEqual({ state: "not_linked", projects: [] });
});

test("a rejected token reports token_expired", async () => {
  windowReader = () => ({ kind: "expired" });
  const response = await post(goodPayload);
  expect(await response.json()).toEqual({ state: "token_expired", projects: [] });
});

test("a hackatime outage answers 502", async () => {
  windowReader = () => ({ kind: "unavailable" });
  const response = await post(goodPayload);
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "hackatime_unavailable" });
});

test("one read covers the window and only requested projects are returned", async () => {
  windowReader = () => ({
    kind: "ok",
    rows: [
      { name: "Alpha", total_seconds: 60 },
      { name: "Beta", total_seconds: 120 },
      { name: "Unrequested", total_seconds: 999 }
    ]
  });
  const response = await post({ ...goodPayload, projects: ["Alpha", "Beta"] });
  const body = (await response.json()) as { projects: { name: string; seconds: number }[] };
  expect(body.projects.map((project) => project.name)).toEqual(["Alpha", "Beta"]);
  expect(body.projects.map((project) => project.seconds)).toEqual([60, 120]);
  expect(readWindows).toEqual(["2026-09-01..2026-09-03"]);
});

test("a project with no time comes back with zero seconds and null days", async () => {
  const response = await post(goodPayload);
  expect(await response.json()).toEqual({
    state: "ok",
    projects: [{ name: "Alpha", seconds: 0, days: null, ai_seconds: null }]
  });
});

test("makers are matched by any one identifier", async () => {
  await post({ ...goodPayload, maker: { slack_id: "U0123ABCD" } });
  expect(JSON.stringify(userQuery)).toContain("U0123ABCD");
});

test("identifiers that point at different users are refused", async () => {
  userByQuery = (where) => ("hackatimeUid" in where ? { id: "maker" } : { id: "someone-else" });
  const response = await post({ ...goodPayload, maker: { hackatime_id: "1", slack_id: "U1" } });
  expect(await response.json()).toEqual({ state: "unknown_user", projects: [] });
});

test("every supplied identifier must resolve", async () => {
  userByQuery = (where) => ("hackatimeUid" in where ? { id: "maker" } : null);
  const response = await post({ ...goodPayload, maker: { hackatime_id: "1", slack_id: "U1" } });
  expect(await response.json()).toEqual({ state: "unknown_user", projects: [] });
});

test("invalid windows and project lists are rejected", async () => {
  const bad = [
    { ...goodPayload, start: "2026-09-05", end: "2026-09-01" },
    { ...goodPayload, start: "2025-01-01", end: "2026-09-01" },
    { ...goodPayload, projects: Array.from({ length: 21 }, (_, index) => `p${index}`) },
    { ...goodPayload, projects: [] },
    { ...goodPayload, projects: [" "] },
    { ...goodPayload, start: "2026-02-30" },
    { ...goodPayload, maker: {} }
  ];
  for (const payload of bad) {
    const response = await post(payload);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
  }
});

test("a window of exactly 400 days is accepted", async () => {
  const response = await post({ ...goodPayload, start: "2025-08-01", end: "2026-09-04" });
  expect(response.status).toBe(200);
});

test("malformed json and oversized bodies are rejected", async () => {
  const raw = "{not json";
  expect((await post(null, { rawBody: raw })).status).toBe(400);
  const huge = JSON.stringify({ ...goodPayload, pad: "x".repeat(20_000) });
  expect((await post(null, { rawBody: huge })).status).toBe(413);
});

test("without ranges the answer is unchanged and nothing extra is read", async () => {
  windowReader = () => ({ kind: "ok", rows: [{ name: "Alpha", total_seconds: 600 }] });
  const unchanged =
    '{"state":"ok","projects":[{"name":"Alpha","seconds":600,"days":null,"ai_seconds":null}]}';
  expect(await (await post(goodPayload)).text()).toBe(unchanged);
  expect(await (await post({ ...goodPayload, ranges: false })).text()).toBe(unchanged);
  expect(archivedAsked).toEqual([false, false]);
  expect(rangeReads).toEqual([]);
});

test("with ranges each project carries its first and last time in whole seconds", async () => {
  windowReader = () => ({ kind: "ok", rows: [{ name: "alpha", total_seconds: 600 }] });
  rangeRead = {
    ok: true,
    ranges: new Map([
      ["alpha", { first: "2026-09-01T08:00:00.900Z", last: "2026-09-03T21:30:10.999Z" }]
    ])
  };
  const response = await post({ ...goodPayload, ranges: true });
  expect(await response.json()).toEqual({
    state: "ok",
    projects: [
      {
        name: "Alpha",
        seconds: 600,
        days: null,
        ai_seconds: null,
        first_at: "2026-09-01T08:00:00Z",
        last_at: "2026-09-03T21:30:10Z",
        archived_seconds: 0
      }
    ]
  });
  expect(rangeReads).toEqual([
    { names: ["alpha"], start: "2026-09-01", end: "2026-09-03T23:59:59.000Z" }
  ]);
});

type TimedProject = { seconds: number; first_at: string | null; last_at: string | null };

async function timedProjects(projects: string[]): Promise<TimedProject[]> {
  const response = await post({ ...goodPayload, projects, ranges: true });
  expect(response.status).toBe(200);
  return ((await response.json()) as { projects: TimedProject[] }).projects;
}

test("a failed range read gives nulls and keeps the seconds", async () => {
  windowReader = () => ({ kind: "ok", rows: [{ name: "Alpha", total_seconds: 600 }] });
  rangeRead = { ok: false, error: "down" };
  expect(await timedProjects(["Alpha"])).toMatchObject([
    { seconds: 600, first_at: null, last_at: null }
  ]);
});

test("one project without a range leaves the others alone", async () => {
  windowReader = () => ({
    kind: "ok",
    rows: [
      { name: "Alpha", total_seconds: 600 },
      { name: "Beta", total_seconds: 0 }
    ]
  });
  rangeRead = {
    ok: false,
    error: "Beta has none",
    found: new Map([["Alpha", { first: "2026-09-01T08:00:00Z", last: "2026-09-02T09:00:00Z" }]])
  };
  expect(await timedProjects(["Alpha", "Beta"])).toMatchObject([
    { first_at: "2026-09-01T08:00:00Z", last_at: "2026-09-02T09:00:00Z" },
    { seconds: 0, first_at: null, last_at: null }
  ]);
});

test("times outside the asked days are not passed on", async () => {
  windowReader = () => ({ kind: "ok", rows: [{ name: "Alpha", total_seconds: 600 }] });
  rangeRead = {
    ok: true,
    ranges: new Map([["Alpha", { first: "2026-08-31T23:59:59Z", last: "2026-09-02T09:00:00Z" }]])
  };
  expect(await timedProjects(["Alpha"])).toMatchObject([{ first_at: null, last_at: null }]);
});

test("with ranges an archived project's time is told apart, in one read", async () => {
  windowReader = () => ({
    kind: "ok",
    rows: [
      { name: "Alpha", total_seconds: 600, archived: true },
      { name: "Beta", total_seconds: 300 }
    ]
  });
  const response = await post({ ...goodPayload, projects: ["Alpha", "Beta", "Gone"], ranges: true });
  const { projects } = (await response.json()) as { projects: Record<string, unknown>[] };
  expect(projects.map((project) => [project.seconds, project.archived_seconds])).toEqual([
    [0, 600],
    [300, 0],
    [0, 0]
  ]);
  expect(archivedAsked).toEqual([true]);
});

test("ranges has to be a boolean", async () => {
  expect((await post({ ...goodPayload, ranges: "yes" })).status).toBe(400);
});
