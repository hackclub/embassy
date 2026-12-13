import { beforeEach, expect, mock, test } from "bun:test";
import { createHmac } from "node:crypto";

type DayRead = { kind: "ok"; seconds: number } | { kind: "expired" } | { kind: "unavailable" };

let storedUser: { id: string } | null = { id: "maker" };
let linkedAccount: { hackatimeUid: string; accessToken: string } | null = {
  hackatimeUid: "1",
  accessToken: "token"
};
let userQuery: unknown;
let userByQuery: ((where: Record<string, unknown>) => { id: string } | null) | null = null;
let dayReader: (name: string, day: string) => DayRead = () => ({ kind: "ok", seconds: 0 });
const readNames: string[] = [];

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
mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => linkedAccount,
  readProjectDaySeconds: async (_token: string, name: string, day: string) => {
    readNames.push(name);
    return dayReader(name, day);
  }
}));

const { POST } = await import("@/app/api/thesis/hackatime/route");
const { resetThesisReplayCache } = await import("@/lib/thesis-hackatime");

const secret = "test-secret";

function setEnabled(enabled: boolean): void {
  process.env.FEATURE_THESIS = enabled ? "true" : "false";
  process.env.THESIS_URL = "http://localhost:9";
  process.env.THESIS_PROGRAM_ID = "program";
  process.env.THESIS_SIGNING_SECRET = secret;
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
  storedUser = { id: "maker" };
  linkedAccount = { hackatimeUid: "1", accessToken: "token" };
  dayReader = () => ({ kind: "ok", seconds: 0 });
  readNames.length = 0;
  userQuery = undefined;
  userByQuery = null;
});

test("a good signature returns per-day seconds inside the window", async () => {
  dayReader = (_name, day) => ({ kind: "ok", seconds: day === "2026-09-02" ? 600 : 0 });
  const response = await post(goodPayload);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    state: "ok",
    projects: [
      { name: "Alpha", seconds: 600, days: { "2026-09-02": 600 }, ai_seconds: null }
    ]
  });
});

test("a bad signature is refused", async () => {
  const response = await post(goodPayload, { signature: "ab".repeat(32) });
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ error: "unauthorized" });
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
  dayReader = () => ({ kind: "expired" });
  const response = await post(goodPayload);
  expect(await response.json()).toEqual({ state: "token_expired", projects: [] });
});

test("a hackatime outage answers 502", async () => {
  dayReader = () => ({ kind: "unavailable" });
  const response = await post(goodPayload);
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "hackatime_unavailable" });
});

test("only requested projects and days inside the window are read", async () => {
  const days: string[] = [];
  dayReader = (_name, day) => {
    days.push(day);
    return { kind: "ok", seconds: 60 };
  };
  const response = await post({ ...goodPayload, projects: ["Alpha", "Beta"] });
  const body = (await response.json()) as { projects: { name: string; seconds: number }[] };
  expect(body.projects.map((project) => project.name)).toEqual(["Alpha", "Beta"]);
  expect(body.projects.map((project) => project.seconds)).toEqual([180, 180]);
  expect(new Set(readNames)).toEqual(new Set(["Alpha", "Beta"]));
  expect(days.every((day) => day >= "2026-09-01" && day <= "2026-09-03")).toBe(true);
});

test("a project with no time comes back with zero seconds and no days", async () => {
  const response = await post(goodPayload);
  expect(await response.json()).toEqual({
    state: "ok",
    projects: [{ name: "Alpha", seconds: 0, days: {}, ai_seconds: null }]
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
