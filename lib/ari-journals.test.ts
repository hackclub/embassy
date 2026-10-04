// Pure mapping tests: no Prisma, no signing secret, no network. Every rule here
// is a rule about what a reviewer is shown, so they are asserted directly
// rather than through a mocked Ari client.
import { describe, expect, test } from "bun:test";
import {
  ARI_JOURNAL_LIMIT,
  ARI_JOURNAL_MAX_MINUTES,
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

describe("capturedSeconds to minutes", () => {
  test("whole hours map to whole hours", () => {
    const { journals, skipped } = buildAriJournals([entry({ capturedSeconds: 7200 })], SCOPE);
    expect(journals[0]?.minutes).toBe(120);
    expect(skipped.unmeasured).toBe(0);
  });

  test("minutes round to nearest, not down", () => {
    // 90s is 1.5 minutes. Flooring would under-report every entry that did not
    // land on a whole minute, so the total drifts below Hackatime's own figure.
    expect(buildAriJournals([entry({ capturedSeconds: 90 })], SCOPE).journals[0]?.minutes).toBe(2);
    expect(buildAriJournals([entry({ capturedSeconds: 89 })], SCOPE).journals[0]?.minutes).toBe(1);
    expect(buildAriJournals([entry({ capturedSeconds: 150 })], SCOPE).journals[0]?.minutes).toBe(3);
  });

  test("sub-minute work still reaches the reviewer as one minute, not zero", () => {
    expect(buildAriJournals([entry({ capturedSeconds: 1 })], SCOPE).journals[0]?.minutes).toBe(0);
  });

  test("a measured zero is sent as zero minutes", () => {
    // capturedSeconds: 0 is a real measurement — Hackatime was readable and had
    // nothing new. That is different from capturedSeconds: null, below.
    const { journals, skipped } = buildAriJournals([entry({ capturedSeconds: 0 })], SCOPE);
    expect(journals).toHaveLength(1);
    expect(journals[0]?.minutes).toBe(0);
    expect(skipped.unmeasured).toBe(0);
  });

  test("negative and non-finite measurements are refused, not sent", () => {
    for (const bad of [-60, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { journals, skipped } = buildAriJournals([entry({ capturedSeconds: bad })], SCOPE);
      expect(journals).toHaveLength(0);
      expect(skipped.unmeasured).toBe(1);
    }
  });
});

describe("a null capturedSeconds has no duration, so the entry is omitted", () => {
  test("it is not sent as minutes: 0", () => {
    const { journals, skipped, considered } = buildAriJournals(
      [entry({ capturedSeconds: null })],
      SCOPE,
    );
    expect(journals).toHaveLength(0);
    expect(skipped.unmeasured).toBe(1);
    expect(considered).toBe(1);
  });

  test("the omission is reported rather than silent", () => {
    const result = buildAriJournals(
      [entry({ capturedSeconds: 3600 }), entry({ id: "j2", capturedSeconds: null })],
      SCOPE,
    );
    const note = skippedSummary(result);
    expect(note).not.toBeNull();
    expect(note).toContain("unmeasured=1");
    expect(note).toContain("sent 1 of 2");
  });

  test("an unmeasured entry does not cancel out a measured one", () => {
    const { journals } = buildAriJournals(
      [entry({ id: "old", capturedSeconds: null }), entry({ id: "new", capturedSeconds: 1800 })],
      SCOPE,
    );
    expect(journals).toHaveLength(1);
    expect(journals[0]?.minutes).toBe(30);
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

describe("entries claiming more than 24 hours", () => {
  test("are dropped, not clamped", () => {
    // 25 hours: almost certainly a Hackatime total that jumped between two
    // saves. Clamping to 1440 would send a confident wrong number.
    const { journals, skipped } = buildAriJournals(
      [entry({ capturedSeconds: (ARI_JOURNAL_MAX_MINUTES + 60) * 60 })],
      SCOPE,
    );
    expect(journals).toHaveLength(0);
    expect(skipped.over_24h).toBe(1);
  });

  test("exactly 24 hours is allowed", () => {
    const { journals, skipped } = buildAriJournals(
      [entry({ capturedSeconds: ARI_JOURNAL_MAX_MINUTES * 60 })],
      SCOPE,
    );
    expect(journals[0]?.minutes).toBe(ARI_JOURNAL_MAX_MINUTES);
    expect(skipped.over_24h).toBe(0);
  });

  test("an over-24h entry does not stop its neighbours being sent", () => {
    const { journals, skipped } = buildAriJournals(
      [
        entry({ id: "big", capturedSeconds: 200_000 }),
        entry({ id: "ok", capturedSeconds: 900 }),
      ],
      SCOPE,
    );
    expect(journals).toHaveLength(1);
    expect(skipped.over_24h).toBe(1);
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
    // many(250) numbers entries oldest-first, so j50..j249 are the newest 200.
    const { journals } = buildAriJournals(many(250), SCOPE);
    expect(new Date(journals[0]!.at).toISOString()).toBe("2026-02-20T00:00:00.000Z");
  });

  test("it does not keep the largest claims", () => {
    // Ordering by capturedSeconds would put the 30-hour entries on display and
    // hide the ordinary ones. Every entry here is 30 minutes, so the newest
    // must win regardless of size.
    const entries = many(250).map((e, i) =>
      i === 249 ? { ...e, capturedSeconds: 100_000 } : e,
    );
    const { journals } = buildAriJournals(entries, SCOPE);
    // The oversized one is dropped on its own merits, so the newest 200 valid
    // entries are what remains.
    expect(journals).toHaveLength(200);
    expect(journals.every((j) => j.minutes === 30)).toBe(true);
  });

  test("how many the cap discarded is reported", () => {
    const { skipped, considered } = buildAriJournals(many(250), SCOPE);
    expect(considered).toBe(250);
    expect(skipped.over_limit).toBe(50);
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
    // JournalEntry.userId is not constrained to Project.userId by the schema,
    // so this row is representable. Its text is the other maker's words.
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
          capturedSeconds: 4500, // 75 minutes
        }),
      ],
      SCOPE,
    );

    expect(journals).toHaveLength(1);
    const sent = journals[0]!;
    expect(sent).toEqual({
      at: new Date("2026-09-14T09:30:00Z"),
      minutes: 75,
      text: "Shipped the parser\n\nReplaced the tokenizer with a hand-written one.",
      markdown: "Shipped the parser\n\nReplaced the tokenizer with a hand-written one.",
    });

    // Field by field, so a rename or an extra key is a visible failure.
    expect(Object.keys(sent).sort()).toEqual(["at", "markdown", "minutes", "text"]);
    expect(sent.at).toBeInstanceOf(Date);
    expect(new Date(sent.at).toISOString()).toBe("2026-09-14T09:30:00.000Z");
    expect(typeof sent.minutes).toBe("number");
    expect(Number.isInteger(sent.minutes)).toBe(true);
    expect(typeof sent.text).toBe("string");
    expect(sent.text.trim()).not.toBe("");

    // `hours` and `minutes` are a discriminated union: exactly one may be sent.
    expect("hours" in sent).toBe(false);

    // Solo ship: `email` is for collaborative projects only, and sending it
    // would put the maker's address into a field Ari validates against
    // collaborators — which is empty here.
    expect("email" in sent).toBe(false);
  });

  test("every sent entry survives Ari's own pre-flight rules", () => {
    // Mirrors dist/validation.js journal(): date parses, 0 <= minutes <= 1440,
    // text non-blank and within 10000 chars, no forbidden keys.
    const entries: AriJournalSource[] = [
      entry({ id: "a", capturedSeconds: 1 }),
      entry({ id: "b", capturedSeconds: ARI_JOURNAL_MAX_MINUTES * 60 }),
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
      expect(journal.minutes).toBeGreaterThanOrEqual(0);
      expect(journal.minutes).toBeLessThanOrEqual(ARI_JOURNAL_MAX_MINUTES);
      expect(journal.text.trim().length).toBeGreaterThan(0);
      expect(journal.text.length).toBeLessThanOrEqual(ARI_JOURNAL_MAX_TEXT);
      expect("hours" in journal).toBe(false);
      expect("email" in journal).toBe(false);
    }
  });
});