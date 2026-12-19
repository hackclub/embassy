import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { getThesisStageCounts, resetThesisQueueCache } from "@/lib/thesisQueue";

const thesisEnv = {
  FEATURE_THESIS: "true",
  THESIS_URL: "https://thesis.example.test/",
  THESIS_PROGRAM_ID: "embassy",
  THESIS_SIGNING_SECRET: "signing-secret",
  THESIS_WEBHOOK_SECRET: "webhook-secret",
};
const original = { ...process.env };

type Call = { url: string; headers: Headers };

function fakeFetch(
  respond: () => Response | Promise<Response>,
  calls: Call[] = [],
) {
  const impl = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    return respond();
  };
  return impl as unknown as typeof fetch;
}

const okBody = () => Response.json({ t1: 4, fraud: 2, t2: 7, t3: 1 });

beforeEach(() => {
  Object.assign(process.env, thesisEnv);
  resetThesisQueueCache();
});

afterEach(() => {
  process.env = { ...original };
});

describe("getThesisStageCounts", () => {
  it("calls the program queue endpoint with the ingest bearer", async () => {
    const calls: Call[] = [];
    const counts = await getThesisStageCounts(0, fakeFetch(okBody, calls));
    expect(counts).toEqual({ t1: 4, fraud: 2, t2: 7, t3: 1 });
    expect(calls[0]?.url).toBe(
      "https://thesis.example.test/api/ingest/embassy/queue",
    );
    expect(calls[0]?.headers.get("authorization")).toBe(
      "Bearer signing-secret",
    );
  });

  it("serves the cached answer for 60 seconds, then refetches", async () => {
    const calls: Call[] = [];
    const impl = fakeFetch(okBody, calls);
    await getThesisStageCounts(1_000, impl);
    await getThesisStageCounts(60_999, impl);
    expect(calls).toHaveLength(1);
    await getThesisStageCounts(61_001, impl);
    expect(calls).toHaveLength(2);
  });

  it("caches a failure too, so a down Thesis is not hammered", async () => {
    const calls: Call[] = [];
    const impl = fakeFetch(() => new Response("nope", { status: 502 }), calls);
    expect(await getThesisStageCounts(0, impl)).toBeNull();
    expect(await getThesisStageCounts(5_000, impl)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it.each([401, 404, 500])("returns null on status %i", async (status) => {
    const impl = fakeFetch(() => new Response("x", { status }));
    expect(await getThesisStageCounts(0, impl)).toBeNull();
  });

  it("returns null on a network error", async () => {
    const impl = fakeFetch(() => {
      throw new Error("connect refused");
    });
    expect(await getThesisStageCounts(0, impl)).toBeNull();
  });

  it("returns null on a malformed body", async () => {
    const impl = fakeFetch(() => Response.json({ t1: "4", fraud: 2, t2: 7 }));
    expect(await getThesisStageCounts(0, impl)).toBeNull();
  });

  it("returns null without calling out when thesis config is blank", async () => {
    process.env.THESIS_URL = "";
    const calls: Call[] = [];
    expect(await getThesisStageCounts(0, fakeFetch(okBody, calls))).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
