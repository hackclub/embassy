import { afterEach, describe, expect, it } from "bun:test";
import { runJournalAction } from "./runJournalAction";

const messages = { failed: "failed", signedOut: "signed out" };
const realFetch = globalThis.fetch;
const sessionIs = (session: unknown) => {
  globalThis.fetch = (async () => Response.json(session)) as unknown as typeof fetch;
};
const boom = async () => {
  throw new Error("unexpected response");
};

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("runJournalAction", () => {
  it("passes the action's answer through", async () => {
    const result = await runJournalAction(async () => ({ error: "locked" }), messages);
    expect(result).toEqual({ error: "locked" });
  });

  it("says the maker is signed out when the session is gone", async () => {
    sessionIs(null);
    expect(await runJournalAction(boom, messages)).toEqual({ error: "signed out" });
  });

  it("says it failed when still signed in", async () => {
    sessionIs({ user: { id: "u1" } });
    expect(await runJournalAction(boom, messages)).toEqual({ error: "failed" });
  });

  it("says it failed when offline", async () => {
    globalThis.fetch = boom as unknown as typeof fetch;
    expect(await runJournalAction(boom, messages)).toEqual({ error: "failed" });
  });
});
