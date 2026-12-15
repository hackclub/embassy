import { describe, expect, test } from "bun:test";
import {
  ARI_JOURNAL_LIMIT,
  ARI_JOURNAL_MAX_TEXT,
  buildAriJournals,
  skippedSummary,
  type AriJournalSource,
} from "./ari-journals";

const SCOPE = { projectId: "proj-1", userId: "maker-1" };

function entry(over: Partial<AriJournalSource> = {}): AriJournalSource {
  return {
    id: "j1",
    userId: "maker-1",
    projectId: "proj-1",
    title: "Wired the parser",
    content: "Hand-rolled a tokenizer, then threw it away.",
    entryDate: new Date("2026-09-14T10:00:00Z"),
    capturedSeconds: 3600,
    ...over,
  };
}

describe("journals are evidence, not time claims", () => {
  test("every entry goes out with minutes: 0 regardless of capturedSeconds", () => {
    for (const capturedSeconds of [7200, 90, 89, 150, 1, 0, null, -60, Number.NaN]) {
      const { journals } = buildAriJournals([entry({ capturedSeconds })], SCOPE);
      expect(journals).toHaveLength(1);
      expect(journals[0]?.minutes).toBe(0);
    }
  });

  test("capturedSeconds is accepted but ignored, so no time is ever attached", () => {
    const { journals, skipped } = buildAriJournals([entry({ capturedSeconds: 7200 })], SCOPE);
    expect(journals).toHaveLength(1);
    expect(journals.reduce((sum, j) => sum + (j.minutes ?? 0), 0)).toBe(0);
    expect(skippedSummary({ skipped, considered: 1 })).toBeNull();
  });
});

describe("text", () => {
  test("title and body are both sent, separated by a blank line", () => {
    const { journals } = buildAriJournals(
      [entry({ title: "Wired the parser", content: "Hand-rolled a tokenizer." })],
      SCOPE,
    );
    expect(journals[0]?.text).toBe("Wired the parser\n\nHand-rolled a tokenizer.");
  });

  test("a title-only journal is still sendable", () => {
    const { journals } = buildAriJournals([entry({ title: "Deploy finally worked", content: "" })], SCOPE);
    expect(journals).toHaveLength(1);
    expect(journals[0]?.text).toBe("Deploy finally worked");
  });

  test("a body-only journal is still sendable", () => {
    const { journals } = buildAriJournals([entry({ title: "   ", content: "Slept on it, woke up, it worked." })], SCOPE);
    expect(journals[0]?.text).toBe("Slept on it, woke up, it worked.");
  });

  test("an entry with neither is dropped rather than sent as an empty string", () => {
    const { journals, skipped } = buildAriJournals(
      [entry({ title: "", content: "" }), entry({ title: "  \n ", content: "\t\t" })],
      SCOPE,
    );
    expect(journals).toHaveLength(0);
    expect(skipped.blank_text).toBe(2);
  });

  test("surrounding whitespace never makes a blank body look non-blank", () => {
    const { journals } = buildAriJournals([entry({ title: "x", content: "   " })], SCOPE);
    expect(journals[0]?.text).toBe("x");
  });

  test("long text is truncated to Ari's cap with a visible marker", () => {
    const { journals } = buildAriJournals(
      [entry({ title: "t", content: "z".repeat(ARI_JOURNAL_MAX_TEXT * 2) })],
      SCOPE,
    );
    const text = journals[0]?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(ARI_JOURNAL_MAX_TEXT);
    expect(text.endsWith("[truncated]")).toBe(true);
  });

  test("markdown is sent alongside text so Ari can render the entry", () => {
    const { journals } = buildAriJournals(
      [entry({ title: "Notes", content: "**bold** and a `code span`" })],
      SCOPE,
    );
    expect(journals[0]?.markdown).toBe(journals[0]?.text);
  });

  test("truncation never splits a surrogate pair", () => {
    const { journals } = buildAriJournals(
      [entry({ title: "t", content: "🎉".repeat(ARI_JOURNAL_MAX_TEXT) })],
      SCOPE,
    );
    const text = journals[0]?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(ARI_JOURNAL_MAX_TEXT);
    expect(text).not.toMatch(/[\uD800-\uDBFF]$/);
  });
});

describe("no duration filter remains", () => {
  test("even a huge capturedSeconds value is sent with minutes: 0", () => {
    const { journals, skipped } = buildAriJournals(
      [entry({ capturedSeconds: 200_000 })],
      SCOPE,
    );
    expect(journals).toHaveLength(1);
    expect(journals[0]?.minutes).toBe(0);
    expect(skippedSummary({ skipped, considered: 1 })).toBeNull();
  });

  test("a large claim does not stop its neighbours being sent", () => {
    const { journals } = buildAriJournals(
      [
        entry({ id: "big", capturedSeconds: 200_000 }),
        entry({ id: "ok", capturedSeconds: 900 }),
      ],
      SCOPE,
    );
    expect(journals).toHaveLength(2);
    expect(journals.every((j) => j.minutes === 0)).toBe(true);
  });
});

describe("the 200 cap", () => {
  const many = (n: number): AriJournalSource[] =>
    Array.from({ length: n }, (_, i) =>
      entry({
        id: `j${String(i).padStart(4, "0")}`,
        entryDate: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000),
        capturedSeconds: 1800,
      }),
    );

  test("250 entries are capped at exactly 200", () => {
    const { journals } = buildAriJournals(many(250), SCOPE);
    expect(journals).toHaveLength(ARI_JOURNAL_LIMIT);
  });

  test("the cap keeps the most recent 200, by entry date", () => {
    const { journals } = buildAriJournals(many(250), SCOPE);
    expect(new Date(journals[0]!.at).toISOString()).toBe("2026-02-20T00:00:00.000Z");
  });

  test("it does not keep the largest claims", () => {
    const entries = many(250).map((e, i) =>
      i === 249 ? { ...e, capturedSeconds: 100_000 } : e,
    );
    const { journals } = buildAriJournals(entries, SCOPE);
    expect(journals).toHaveLength(200);
    expect(journals.every((j) => j.minutes === 0)).toBe(true);
  });

  test("how many the cap discarded is reported", () => {
    const { skipped, considered } = buildAriJournals(many(250), SCOPE);
    expect(considered).toBe(250);
    expect(skipped.over_limit).toBe(50);
  });

  test("a reserved slot leaves room for an entry appended afterwards", () => {
    const { journals, skipped } = buildAriJournals(many(250), SCOPE, 1);
    expect(journals).toHaveLength(ARI_JOURNAL_LIMIT - 1);
    expect(skipped.over_limit).toBe(51);
  });

  test("exactly 200 is not trimmed", () => {
    const { journals, skipped } = buildAriJournals(many(200), SCOPE);
    expect(journals).toHaveLength(200);
    expect(skipped.over_limit).toBe(0);
  });

  test("entries with the same date are ordered deterministically", () => {
    const same = new Date("2026-09-14T00:00:00Z");
    const at = (journals: readonly { at: string | Date }[]): string[] =>
      journals.map((j) => new Date(j.at).toISOString());
    const forward = buildAriJournals(
      [entry({ id: "a", entryDate: same }), entry({ id: "b", entryDate: same })],
      SCOPE,
    ).journals;
    const reversed = buildAriJournals(
      [entry({ id: "b", entryDate: same }), entry({ id: "a", entryDate: same })],
      SCOPE,
    ).journals;
    expect(at(forward)).toEqual(at(reversed));
  });

  test("the output is chronological so a reviewer reads it forwards", () => {
    const { journals } = buildAriJournals(
      [
        entry({ id: "late", entryDate: new Date("2026-09-20T00:00:00Z") }),
        entry({ id: "early", entryDate: new Date("2026-09-01T00:00:00Z") }),
      ],
      SCOPE,
    );
    expect(journals.map((j) => new Date(j.at).toISOString())).toEqual([
      "2026-09-01T00:00:00.000Z",
      "2026-09-20T00:00:00.000Z",
    ]);
  });
});

describe("scope", () => {
  test("an entry on another project is never sent", () => {
    const { journals, skipped } = buildAriJournals(
      [entry({ projectId: "proj-2" }), entry({ id: "j2", projectId: "proj-1" })],
      SCOPE,
    );
    expect(journals).toHaveLength(1);
    expect(skipped.other_project).toBe(1);
  });

  test("an unassigned entry (projectId null) is never sent", () => {
    const { journals, skipped } = buildAriJournals([entry({ projectId: null })], SCOPE);
    expect(journals).toHaveLength(0);
    expect(skipped.other_project).toBe(1);
  });

  test("another user's entry on this project is never sent", () => {
    const { journals, skipped } = buildAriJournals(
      [entry({ userId: "someone-else" }), entry({ id: "j2", userId: "maker-1" })],
      SCOPE,
    );
    expect(journals).toHaveLength(1);
    expect(journals[0]?.text).not.toContain("throw it away");
    expect(skipped.other_user).toBe(1);
  });

  test("a wrong project and a wrong user are counted separately", () => {
    const { skipped } = buildAriJournals(
      [entry({ id: "a", projectId: "proj-2" }), entry({ id: "b", userId: "other" })],
      SCOPE,
    );
    expect(skipped.other_project).toBe(1);
    expect(skipped.other_user).toBe(1);
  });
});

describe("empty and degenerate input", () => {
  test("no entries sends nothing and claims nothing was skipped", () => {
    for (const input of [[], null, undefined]) {
      const result = buildAriJournals(input, SCOPE);
      expect(result.journals).toEqual([]);
      expect(result.considered).toBe(0);
      expect(skippedSummary(result)).toBeNull();
    }
  });

  test("an unusable entryDate is dropped", () => {
    const { journals, skipped } = buildAriJournals(
      [entry({ entryDate: new Date("not a date") })],
      SCOPE,
    );
    expect(journals).toHaveLength(0);
    expect(skipped.bad_date).toBe(1);
  });

  test("summary is null when nothing was dropped", () => {
    const result = buildAriJournals([entry()], SCOPE);
    expect(skippedSummary(result)).toBeNull();
  });

  test("the input array is not mutated", () => {
    const entries = [
      entry({ id: "b", entryDate: new Date("2026-09-20T00:00:00Z") }),
      entry({ id: "a", entryDate: new Date("2026-09-01T00:00:00Z") }),
    ];
    const before = entries.map((e) => e.id);
    buildAriJournals(entries, SCOPE);
    expect(entries.map((e) => e.id)).toEqual(before);
  });
});

describe("the exact payload Ari receives", () => {
  test("one valid entry, asserted field by field", () => {
    const { journals } = buildAriJournals(
      [
        entry({
          id: "j1",
          title: "Shipped the parser",
          content: "Replaced the tokenizer with a hand-written one.",
          entryDate: new Date("2026-09-14T09:30:00Z"),
          capturedSeconds: 4500,
        }),
      ],
      SCOPE,
    );

    expect(journals).toHaveLength(1);
    const sent = journals[0]!;
    expect(sent).toMatchObject({
      at: new Date("2026-09-14T09:30:00Z"),
      minutes: 0,
      text: "Shipped the parser\n\nReplaced the tokenizer with a hand-written one.",
      markdown: "Shipped the parser\n\nReplaced the tokenizer with a hand-written one.",
    });

    expect(Object.keys(sent).sort()).toEqual([
      "at",
      "lapse",
      "markdown",
      "minutes",
      "text",
      "unrecorded_seconds",
    ]);
    expect(sent.at).toBeInstanceOf(Date);
    expect(new Date(sent.at).toISOString()).toBe("2026-09-14T09:30:00.000Z");
    expect(typeof sent.minutes).toBe("number");
    expect(Number.isInteger(sent.minutes)).toBe(true);
    expect(typeof sent.text).toBe("string");
    expect(sent.text.trim()).not.toBe("");

    expect("hours" in sent).toBe(false);

    expect("email" in sent).toBe(false);
  });

  test("every sent entry carries zero minutes and survives Ari's own pre-flight rules", () => {
    const entries: AriJournalSource[] = [
      entry({ id: "a", capturedSeconds: 1 }),
      entry({ id: "b", capturedSeconds: 86_400 }),
      entry({ id: "c", capturedSeconds: null }),
      entry({ id: "d", capturedSeconds: 999_999 }),
      entry({ id: "e", title: "", content: "" }),
      entry({ id: "f", userId: "other" }),
      entry({ id: "g", projectId: "other" }),
      entry({ id: "h", entryDate: new Date("nope") }),
      entry({ id: "i", capturedSeconds: 90 }),
    ];
    const { journals } = buildAriJournals(entries, SCOPE);
    expect(journals.length).toBeGreaterThan(0);
    for (const journal of journals) {
      expect(Number.isNaN(new Date(journal.at).getTime())).toBe(false);
      expect(journal.minutes).toBe(0);
      expect(journal.text.trim().length).toBeGreaterThan(0);
      expect(journal.text.length).toBeLessThanOrEqual(ARI_JOURNAL_MAX_TEXT);
      expect("hours" in journal).toBe(false);
      expect("email" in journal).toBe(false);
    }
  });
});
describe("lapse attachments", () => {
  test("clips and unrecorded time ride along while old fields stay", () => {
    const { journals } = buildAriJournals(
      [
        entry({
          unrecordedSeconds: 600,
          lapses: [{ lapseTimelapseId: "tl1", durationSeconds: 1800, name: "soldering" }],
        }),
      ],
      SCOPE,
    );
    expect(journals[0]).toMatchObject({
      minutes: 0,
      lapse: [{ id: "tl1", seconds: 1800, name: "soldering" }],
      unrecorded_seconds: 600,
    });
  });

  test("entries without clips send an empty list and zero", () => {
    const { journals } = buildAriJournals([entry()], SCOPE);
    expect(journals[0]?.lapse).toEqual([]);
    expect(journals[0]?.unrecorded_seconds).toBe(0);
  });
});
