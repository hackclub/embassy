import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { formatHackatimeRanges } from "./unified";

// other suites mock @/lib/hackatime for the whole run, so load a private copy
const unmockedPath = "./hackatime.ts?unmocked";
const {
  fetchClaimedDaySecondsCached,
  fetchProjectDateRanges,
  readTrackedTime,
  readWindowProjectRows,
  sumArchivedSeconds,
  sumClaimedSeconds,
} = (await import(unmockedPath)) as typeof import("./hackatime");

const realFetch = globalThis.fetch;
let currentFetch: typeof fetch | undefined = realFetch;

beforeEach(() => {
  currentFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = currentFetch ?? realFetch;
});

const ENDPOINT =
  "https://hackatime.hackclub.com/api/v1/users/12345/projects/details";
const NOW = new Date("2026-10-06T12:00:00.000Z");

let seenUrl = "";

function respondWith(body: unknown, status = 200): void {
  globalThis.fetch = (async (input: string | URL | Request) => {
    seenUrl = typeof input === "string" ? input : String(input);
    return new Response(status === 200 ? JSON.stringify(body) : "", { status });
  }) as unknown as typeof fetch;
}

function respondWithRaw(body: string): void {
  globalThis.fetch = (async () =>
    new Response(body, { status: 200 })) as unknown as typeof fetch;
}

const lookup = (projects: string[], startDate = "2026-06-01") =>
  fetchProjectDateRanges("token", "12345", projects, startDate, NOW);

describe("fetchProjectDateRanges", () => {
  it("reads a range for every claimed project", async () => {
    respondWith({
      projects: [
        {
          name: "hackatime-project",
          first_heartbeat: "2026-07-20T09:00:00Z",
          last_heartbeat: "2026-07-22T23:59:00Z",
        },
        {
          name: "hackatime-project-2",
          first_heartbeat: "2026-07-21T01:00:00Z",
          last_heartbeat: "2026-07-23T12:00:00Z",
        },
      ],
    });
    const r = await lookup(["hackatime-project", "hackatime-project-2"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ranges.get("hackatime-project")).toEqual({
      first: "2026-07-20T09:00:00Z",
      last: "2026-07-22T23:59:00Z",
    });
  });

  it("asks Hackatime for the window, because omitting it reports a first date a year late", async () => {
    respondWith({ projects: [] });
    await lookup(["demo"]);
    const sent = new URL(seenUrl);
    expect(`${sent.origin}${sent.pathname}`).toBe(ENDPOINT);
    expect(sent.searchParams.get("start")).toBe("2026-06-01T00:00:00.000Z");
    expect(sent.searchParams.get("end")).toBe("2026-10-06T12:00:00.000Z");
    expect(sent.searchParams.get("projects")).toBe("demo");
  });

  it("normalises a full ISO start date to the same instant", async () => {
    respondWith({ projects: [] });
    await lookup(["demo"], "2026-06-01T09:30:00Z");
    expect(new URL(seenUrl).searchParams.get("start")).toBe(
      "2026-06-01T09:30:00.000Z",
    );
  });

  it("sends the maker's own token, and asks for the named projects", async () => {
    let sentInit: RequestInit | undefined;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      seenUrl = input;
      sentInit = init;
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    await lookup(["one", "two"]);
    const headers = sentInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer token");
    expect(new URL(seenUrl).searchParams.get("projects")).toBe("one,two");
  });

  it("lists every project in one call, urlencoded", async () => {
    respondWith({ projects: [] });
    await lookup(["arcane.fallout", "a b"]);
    expect(seenUrl).toContain("projects=arcane.fallout%2Ca+b");
  });

  it("refuses a project with no first_heartbeat, and says which", async () => {
    respondWith({
      projects: [
        {
          name: "hackatime-project",
          first_heartbeat: null,
          last_heartbeat: "2026-07-22T23:59:00Z",
        },
      ],
    });
    const r = await lookup(["hackatime-project"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("hackatime-project");
    expect(r.error).toContain("first_heartbeat");
    expect(r.error).toContain(ENDPOINT);
  });

  it("refuses a project with no last_heartbeat rather than borrowing the end", async () => {
    respondWith({
      projects: [
        {
          name: "demo",
          first_heartbeat: "2026-07-20T09:00:00Z",
          last_heartbeat: null,
        },
      ],
    });
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("last_heartbeat");
    expect(r.error).toContain("demo");
  });

  it("refuses a project absent from the response, and says which", async () => {
    respondWith({
      projects: [
        {
          name: "hackatime-project",
          first_heartbeat: "2026-07-20T09:00:00Z",
          last_heartbeat: "2026-07-22T23:59:00Z",
        },
      ],
    });
    const r = await lookup(["hackatime-project", "hackatime-project-2"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("hackatime-project-2");
    expect(r.error).toContain("was not in the response");
  });

  it("refuses an unparseable heartbeat rather than formatting a guess", async () => {
    respondWith({
      projects: [
        {
          name: "demo",
          first_heartbeat: "20/07/2026",
          last_heartbeat: "2026-07-22T00:00:00Z",
        },
      ],
    });
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("20/07/2026");
  });

  it("refuses a body with no projects array, naming the endpoint", async () => {
    respondWith({ data: { projects: [] } });
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain(ENDPOINT);
    expect(r.error).toContain("projects");
  });

  it("refuses a body that is not an object", async () => {
    respondWith(["demo"]);
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain(ENDPOINT);
  });

  it("refuses a 200 that is not JSON", async () => {
    respondWithRaw("<html>maintenance</html>");
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("not JSON");
    expect(r.error).toContain(ENDPOINT);
  });

  it("refuses a non-200 and reports the status", async () => {
    for (const status of [401, 403, 404, 500]) {
      respondWith({}, status);
      const r = await lookup(["demo"]);
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.error).toContain(String(status));
      expect(r.error).toContain(ENDPOINT);
    }
  });

  it("refuses when the network fails", async () => {
    globalThis.fetch = (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("could not be reached");
  });

  it("refuses a start date that is not a date", async () => {
    const r = await lookup(["demo"], "not-a-date");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("not-a-date");
  });

  it("needs no call when there is nothing to look up", async () => {
    globalThis.fetch = (async () => {
      throw new Error("should not be called");
    }) as unknown as typeof fetch;
    const r = await lookup(["  ", ""]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ranges.size).toBe(0);
  });
});

describe("readTrackedTime missing-vs-zero", () => {
  const PROJECTS_URL =
    "https://hackatime.hackclub.com/api/v1/authenticated/projects";

  function respondTracked(
    filtered: unknown,
    unfiltered: unknown,
    opts: { filteredStatus?: number; unfilteredStatus?: number } = {},
  ): void {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(
        typeof input === "string"
          ? input
          : ((input as URL).toString?.() ?? input),
      );
      const u = new URL(url, PROJECTS_URL);
      const hasStart =
        u.searchParams.has("start") || u.searchParams.has("start_date");
      const body = hasStart ? filtered : unfiltered;
      const status = hasStart
        ? (opts.filteredStatus ?? 200)
        : (opts.unfilteredStatus ?? 200);
      return new Response(status === 200 ? JSON.stringify(body) : "", {
        status,
      });
    }) as unknown as typeof fetch;
  }

  it("a project on the account but outside the window resolves to 0, not missing", async () => {
    respondTracked(
      { projects: [] },
      {
        projects: [{ name: "GitPurge", total_seconds: 21600, archived: false }],
      },
    );
    const r = await readTrackedTime("token", ["GitPurge"], "2026-10-10");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.missing).toEqual([]);
    expect(r.seconds.get("GitPurge")).toBe(0);
  });

  it("asks once when only the seconds are wanted", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ projects: [{ name: "Other", total_seconds: 100 }] }));
    }) as unknown as typeof fetch;
    const r = await readTrackedTime("token", ["GitPurge", "Other"], "2026-10-10", {
      secondsOnly: true,
    });
    expect(calls).toBe(1);
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect([...r.seconds]).toEqual([["Other", 100]]);
  });

  it("a name on neither list is still reported missing", async () => {
    respondTracked(
      { projects: [] },
      { projects: [{ name: "Other", total_seconds: 100, archived: false }] },
    );
    const r = await readTrackedTime("token", ["GitPurge"], "2026-10-10");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.missing).toEqual(["GitPurge"]);
  });

  it("a failed verification read is unavailable, not a rename order", async () => {
    respondTracked(
      { projects: [] },
      { projects: [] },
      { unfilteredStatus: 500 },
    );
    const r = await readTrackedTime("token", ["GitPurge"], "2026-10-10");
    expect(r.kind).toBe("unavailable");
  });

  it("trims names and accepts string totals from Hackatime", async () => {
    respondTracked(
      {
        projects: [
          { name: "GitPurge ", total_seconds: "21600", archived: false },
        ],
      },
      { projects: [] },
    );
    const r = await readTrackedTime("token", [" GitPurge"], "2026-10-10");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.missing).toEqual([]);
    expect(r.seconds.get(" GitPurge")).toBe(21600);
  });

  it("an archived name is reported as archived, not missing", async () => {
    respondTracked(
      { projects: [] },
      {
        projects: [{ name: "GitPurge", total_seconds: 21600, archived: true }],
      },
    );
    const r = await readTrackedTime("token", ["GitPurge"], "2026-10-10");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.missing).toEqual([]);
    expect(r.archived).toEqual(["GitPurge"]);
    expect(r.seconds.has("GitPurge")).toBe(false);
  });

  it("an archived row in-window with an active account row reads as 0, not archived", async () => {
    respondTracked(
      { projects: [{ name: "GitPurge", total_seconds: 100, archived: true }] },
      {
        projects: [{ name: "GitPurge", total_seconds: 21600, archived: false }],
      },
    );
    const r = await readTrackedTime("token", ["GitPurge"], "2026-10-10");
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.archived).toEqual([]);
    expect(r.seconds.get("GitPurge")).toBe(0);
  });
});

describe("Hackatime ranges into the Airtable column format", () => {
  it("writes the format the base describes, one range per project", async () => {
    respondWith({
      projects: [
        {
          name: "hackatime-project",
          first_heartbeat: "2026-07-20T09:00:00Z",
          last_heartbeat: "2026-07-22T23:59:00Z",
        },
        {
          name: "hackatime-project-2",
          first_heartbeat: "2026-07-21T01:00:00Z",
          last_heartbeat: "2026-07-23T12:00:00Z",
        },
      ],
    });
    const r = await lookup(["hackatime-project", "hackatime-project-2"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const formatted = formatHackatimeRanges(
      ["hackatime-project", "hackatime-project-2"],
      r.ranges,
    );
    expect(formatted.value).toBe(
      "hackatime-project 7/20/2026-7/22/2026, hackatime-project-2 7/21/2026-7/23/2026",
    );
    expect(formatted.missing).toEqual([]);
  });

  it("strips leading zeros, so 7/2/2026 and not 07/02/2026", async () => {
    respondWith({
      projects: [
        {
          name: "demo",
          first_heartbeat: "2026-07-02T00:00:00Z",
          last_heartbeat: "2026-09-04T00:00:00Z",
        },
      ],
    });
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(formatHackatimeRanges(["demo"], r.ranges).value).toBe(
      "demo 7/2/2026-9/4/2026",
    );
  });

  it("reads a single-day range as one date on both sides", async () => {
    respondWith({
      projects: [
        {
          name: "demo",
          first_heartbeat: "2026-07-20T09:00:00Z",
          last_heartbeat: "2026-07-20T21:00:00Z",
        },
      ],
    });
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(formatHackatimeRanges(["demo"], r.ranges).value).toBe(
      "demo 7/20/2026-7/20/2026",
    );
  });

  it("carries a range across a year boundary", async () => {
    respondWith({
      projects: [
        {
          name: "demo",
          first_heartbeat: "2025-12-30T00:00:00Z",
          last_heartbeat: "2026-01-02T00:00:00Z",
        },
      ],
    });
    const r = await lookup(["demo"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(formatHackatimeRanges(["demo"], r.ranges).value).toBe(
      "demo 12/30/2025-1/2/2026",
    );
  });

  it("converts an explicit offset to UTC rather than guessing a zone", () => {
    const formatted = formatHackatimeRanges(
      ["demo"],
      new Map([
        [
          "demo",
          {
            first: "2026-07-20T20:00:00-05:00",
            last: "2026-07-21T02:00:00-05:00",
          },
        ],
      ]),
    );
    expect(formatted.value).toBe("demo 7/21/2026-7/21/2026");
  });

  it("names a project it has no range for instead of writing a bare name", () => {
    const formatted = formatHackatimeRanges(
      ["demo", "other"],
      new Map([
        [
          "other",
          { first: "2026-07-20T00:00:00Z", last: "2026-07-21T00:00:00Z" },
        ],
      ]),
    );
    expect(formatted.value).toBeNull();
    expect(formatted.missing).toEqual(["demo"]);
  });
});

describe("archived projects", () => {
  // hackatime leaves archived projects out unless it is asked for them
  it("are asked for only when wanted", async () => {
    respondWith({ projects: [] });
    await readWindowProjectRows("token", "2026-10-01", "2026-10-05");
    expect(new URL(seenUrl).searchParams.has("include_archived")).toBe(false);
    await readWindowProjectRows("token", "2026-10-01", "2026-10-05", { includeArchived: true });
    expect(new URL(seenUrl).searchParams.get("include_archived")).toBe("true");
  });

  it("are summed apart from the claimed time", () => {
    const rows = [
      { name: "Hub", total_seconds: 300, archived: true },
      { name: "hub", total_seconds: 1200, archived: false },
    ];
    expect(sumArchivedSeconds(rows, ["hub"])).toBe(300);
    expect(sumClaimedSeconds(rows, ["hub"])).toBe(1200);
  });
});

describe("sumClaimedSeconds", () => {
  const row = (name: string, totalSeconds: unknown, archived = false) => ({
    name,
    total_seconds: totalSeconds,
    archived,
  });

  it("sums only hours on claimed, unarchived projects", () => {
    const rows = [
      row("hub", 1200),
      row("hub", 100),
      row("other", 7200),
      row("gone", 3600, true),
    ];
    expect(sumClaimedSeconds(rows, ["hub"])).toBe(1300);
    expect(sumClaimedSeconds(rows, ["hub", "gone"])).toBe(1300);
    expect(sumClaimedSeconds(rows, [])).toBe(0);
    expect(sumClaimedSeconds(rows, ["nope"])).toBe(0);
  });

  it("matches names after trimming and ignores string totals it cannot read", () => {
    expect(sumClaimedSeconds([row(" hub ", 300)], ["hub"])).toBe(300);
    expect(sumClaimedSeconds([row("hub", { bogus: true })], ["hub"])).toBe(0);
  });

  it("matches claimed names case-insensitively so a casing drift is not a silent zero", () => {
    expect(sumClaimedSeconds([row("MyApp", 600)], ["myapp"])).toBe(600);
    expect(sumClaimedSeconds([row("myapp", 600)], ["MyApp"])).toBe(600);
    expect(sumClaimedSeconds([row("My App", 600)], ["my  app"])).toBe(0);
  });
});

describe("fetchClaimedDaySecondsCached", () => {
  function respondWithProjects(calls: { count: number }): void {
    globalThis.fetch = (async () => {
      calls.count++;
      return new Response(
        JSON.stringify({
          projects: [{ name: "MyApp", total_seconds: 600, archived: false }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
  }

  it("asks for the whole day, because a midnight end reads every project as zero", async () => {
    respondWith({
      projects: [{ name: "MyApp", total_seconds: 600, archived: false }],
    });
    await fetchClaimedDaySecondsCached(
      "token",
      "window-user-cached",
      ["myapp"],
      "2026-10-06",
    );
    const url = new URL(seenUrl);
    expect(url.searchParams.get("start_date")).toBe("2026-10-06");
    expect(url.searchParams.get("end_date")).toBe("2026-10-06T23:59:59Z");
  });

  it("serves fresh reads and re-reads once the ttl elapses", async () => {
    const calls = { count: 0 };
    respondWithProjects(calls);
    const clock = 0;
    const uid = "cached-user-a";

    const first = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["myapp"],
      "2026-10-06",
      () => clock,
    );
    expect(first).toBe(600);
    expect(calls.count).toBe(1);

    const cached = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["myapp"],
      "2026-10-06",
      () => clock + 5_000,
    );
    expect(cached).toBe(600);
    expect(calls.count).toBe(1);

    const afterTtl = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["myapp"],
      "2026-10-06",
      () => clock + 20_000,
    );
    expect(afterTtl).toBe(600);
    expect(calls.count).toBe(2);
  });

  it("returns null instead of throwing when the request never completes", async () => {
    const uid = "cached-user-timeout";
    globalThis.fetch = (async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    }) as unknown as typeof fetch;

    const seconds = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["myapp"],
      "2026-10-06",
    );
    expect(seconds).toBeNull();
  });

  it("falls back to the last good read when the live fetch fails", async () => {
    let ok = true;
    const uid = "cached-user-b";
    globalThis.fetch = (async () => {
      if (!ok) return new Response("", { status: 500 });
      return new Response(
        JSON.stringify({
          projects: [{ name: "MyApp", total_seconds: 600, archived: false }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const clock = 0;

    const first = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["myapp"],
      "2026-10-06",
      () => clock,
    );
    expect(first).toBe(600);

    ok = false;
    const stale = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["myapp"],
      "2026-10-06",
      () => clock + 20_000,
    );
    expect(stale).toBe(600);

    const noCache = await fetchClaimedDaySecondsCached(
      "token",
      uid,
      ["nada"],
      "2026-10-06",
      () => clock + 40_000,
    );
    expect(noCache).toBeNull();
  });
});
