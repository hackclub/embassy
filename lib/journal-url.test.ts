import { describe, expect, test } from "bun:test";
import {
  isGithubJournalUrl,
  journalHasContent,
  journalRawUrl,
} from "./journal-url";
import { readJournalResponse } from "./journal-fetch";

const blobUrl = "https://github.com/you/lamp/blob/main/journal.md";

test("accepts a journal.md on github", () => {
  expect(isGithubJournalUrl(blobUrl)).toBe(true);
  expect(isGithubJournalUrl("https://github.com/you/lamp/blob/main/docs/JOURNAL.md")).toBe(true);
  expect(isGithubJournalUrl("https://raw.githubusercontent.com/you/lamp/main/journal.md")).toBe(
    true,
  );
});

test("refuses anything that is not a markdown file on github", () => {
  expect(isGithubJournalUrl(null)).toBe(false);
  expect(isGithubJournalUrl("")).toBe(false);
  expect(isGithubJournalUrl("not a url")).toBe(false);
  expect(isGithubJournalUrl("https://github.com/you/lamp")).toBe(false);
  expect(isGithubJournalUrl("https://github.com/you/lamp/journal.md")).toBe(false);
  expect(isGithubJournalUrl("http://github.com/you/lamp/blob/main/journal.md")).toBe(false);
  expect(isGithubJournalUrl("https://evilgithub.com/you/lamp/blob/main/journal.md")).toBe(false);
  expect(isGithubJournalUrl("https://gitlab.com/you/lamp/-/blob/main/journal.md")).toBe(false);
});

test("reads blob links from the raw host", () => {
  expect(journalRawUrl(blobUrl)).toBe("https://raw.githubusercontent.com/you/lamp/main/journal.md");
  expect(journalRawUrl("https://github.com/you/lamp/blob/main/docs/journal.md?plain=1#L4")).toBe(
    "https://raw.githubusercontent.com/you/lamp/main/docs/journal.md",
  );
});

test("a journal with only headings or comments counts as empty", () => {
  expect(journalHasContent("")).toBe(false);
  expect(journalHasContent("   \n\n")).toBe(false);
  expect(journalHasContent("# Journal\n\n## Day 1\n")).toBe(false);
  expect(journalHasContent("# Journal\n<!-- write here -->\n")).toBe(false);
  expect(journalHasContent("# Journal\n\nSoldered the board, 2h.")).toBe(true);
});

describe("reading the journal response", () => {
  test("returns the markdown of a filled-in journal", async () => {
    const body = "# Lamp\n\nDay 1: wired the charger, 2h.";
    expect(await readJournalResponse(new Response(body, { status: 200 }))).toEqual({
      ok: true,
      markdown: body,
    });
  });

  test("a body that fails mid-read is a retryable error, not a throw", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new DOMException("timed out", "TimeoutError"));
      },
    });
    const result = await readJournalResponse(new Response(body, { status: 200 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("couldn't reach GitHub");
  });

  test("refuses an empty journal", async () => {
    const result = await readJournalResponse(new Response("# Journal\n", { status: 200 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("empty");
  });

  test("refuses a missing or private journal", async () => {
    for (const status of [404, 403]) {
      const result = await readJournalResponse(new Response("", { status }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("public");
    }
  });

  test("reports github being unreachable instead of calling the journal empty", async () => {
    const result = await readJournalResponse(null);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("couldn't reach GitHub");
  });
});
