import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { UnjournaledWarning } from "./UnjournaledWarning";

describe("UnjournaledWarning", () => {
  test("it shows the message, both figures, and both choices", () => {
    const html = renderToStaticMarkup(
      <UnjournaledWarning
        message="Only journaled time counts toward review."
        journaledLabel="1h"
        unjournaledLabel="45m"
        pending={false}
        onJournalFirst={() => {}}
        onConfirm={() => {}}
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Only journaled time counts toward review.");
    expect(html).toContain("1h");
    expect(html).toContain("45m");
    expect(html).toContain("Write a journal entry first");
    expect(html).toContain("Submit with journaled time only");
  });

  test("the confirm button is disabled while submitting", () => {
    const html = renderToStaticMarkup(
      <UnjournaledWarning
        message="Only journaled time counts toward review."
        journaledLabel="1h"
        unjournaledLabel="45m"
        pending
        onJournalFirst={() => {}}
        onConfirm={() => {}}
      />,
    );
    expect(html).toContain("disabled");
    expect(html).toContain("Submitting…");
  });
});
