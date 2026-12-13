import { afterEach, describe, expect, it } from "bun:test";

// other suites mock @/lib/hackatime for the whole run, so load a private copy
const unmockedPath = "./hackatime.ts?projectNames";
const { classifyProjectNamesRead, readProjectNames } = (await import(
  unmockedPath
)) as typeof import("./hackatime");

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubFetch(handler: () => Response | Promise<Response>) {
  globalThis.fetch = (async () => handler()) as unknown as typeof fetch;
}

describe("classifyProjectNamesRead", () => {
  it("treats 401 and 403 as an expired link", () => {
    for (const status of [401, 403]) {
      expect(
        classifyProjectNamesRead({ status, ok: false, rows: null }),
      ).toEqual({ kind: "expired" });
    }
  });

  it("treats rate limits, server errors and no response as unavailable", () => {
    for (const status of [429, 500, 502, 503, 0]) {
      expect(
        classifyProjectNamesRead({ status, ok: false, rows: null }),
      ).toEqual({ kind: "unavailable" });
    }
  });

  it("treats an unrecognised body as unavailable", () => {
    expect(
      classifyProjectNamesRead({ status: 200, ok: true, rows: null }),
    ).toEqual({ kind: "unavailable" });
  });

  it("drops archived, placeholder and blank rows and sorts the rest", () => {
    expect(
      classifyProjectNamesRead({
        status: 200,
        ok: true,
        rows: [
          { name: "zeta" },
          { name: " alpha " },
          { name: "alpha" },
          { name: "old", archived: true },
          { name: "Other" },
          { name: "<<LAST_PROJECT>>" },
          { name: "   " },
          { name: 7 },
        ],
      }),
    ).toEqual({ kind: "ok", projects: ["alpha", "zeta"] });
  });

  it("returns ok with no projects for a linked account with none yet", () => {
    expect(
      classifyProjectNamesRead({ status: 200, ok: true, rows: [] }),
    ).toEqual({ kind: "ok", projects: [] });
  });
});

describe("readProjectNames", () => {
  it("reports expired on a 401 from Hackatime", async () => {
    stubFetch(() => new Response("no", { status: 401 }));
    expect(await readProjectNames("token")).toEqual({ kind: "expired" });
  });

  it("reports unavailable on a 5xx from Hackatime", async () => {
    stubFetch(() => new Response("down", { status: 503 }));
    expect(await readProjectNames("token")).toEqual({ kind: "unavailable" });
  });

  it("reports unavailable when the request throws", async () => {
    stubFetch(() => {
      throw new Error("network down");
    });
    expect(await readProjectNames("token")).toEqual({ kind: "unavailable" });
  });

  it("reports ok with the project names on success", async () => {
    stubFetch(() =>
      Response.json({ projects: [{ name: "beta" }, { name: "alpha" }] }),
    );
    expect(await readProjectNames("token")).toEqual({
      kind: "ok",
      projects: ["alpha", "beta"],
    });
  });
});
