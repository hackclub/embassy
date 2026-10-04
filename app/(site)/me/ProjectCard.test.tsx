import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ProjectCard, {
  NoticeList,
  collectNotices,
  type NoticeState,
  type ProjectCardData,
} from "./ProjectCard";

// There is no DOM in this suite — no happy-dom, no testing-library — because the
// repo has never had one and adding one is not a thing a UI change should do.
// So the sheet, which only exists behind a click, is rendered directly through
// its two exported pieces, and the card is rendered as the server sends it. That
// is enough for the two invariants that matter and that a screenshot cannot
// prove: that the card's height cannot depend on what the server said, and that
// the reviewer's note is still real text in ordinary flow.

function project(over: Partial<ProjectCardData> = {}): ProjectCardData {
  return {
    id: "p_kyoumi",
    title: "Kyoumi",
    description: "A tiny hardware synth",
    githubUrl: null,
    demoUrl: null,
    hackatimeProjects: ["kyoumi"],
    aiDeclaration: null,
    thumbnailUrl: null,
    submissionStatus: "DRAFT",
    reviewReason: null,
    hackatimeHours: 3,
    ariSendError: null,
    ariDecision: null,
    unifiedError: null,
    journalEntries: [],
    ...over,
  };
}

/** A card with nothing waiting on it: the baseline every other case compares to. */
const IDLE: NoticeState = {
  outcome: null,
  nextStep: "Change whatever you want and send the project again, or ask us about it.",
  cutError: null,
  cutOk: null,
  retryError: null,
  retryPending: false,
  onRetry: () => {},
};

const state = (over: Partial<NoticeState> = {}): NoticeState => ({ ...IDLE, ...over });

/**
 * Everything allowed to sit in the card's flow: its content block with the
 * corner row and the live region taken out. The corner row is excluded because
 * it *is* the notification affordance — what must be constant is everything
 * below and around it.
 */
function flow(html: string): string {
  const start = '<div class="boarding-content">';
  const end = '<div class="boarding-links">';
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  return html
    .slice(from + start.length, to)
    .replace(/<p class="sr-only" role="status">[\s\S]*?<\/p>/, "")
    .replace(/<div class="boarding-badge-row">[\s\S]*?<\/div>/, "");
}

const card = (p: ProjectCardData) => renderToStaticMarkup(<ProjectCard project={p} />);
const sheet = (notices: ReturnType<typeof collectNotices>) =>
  renderToStaticMarkup(<NoticeList notices={notices} />);

const LONG_ERROR =
  "Ari returned 503 for three consecutive attempts and the submission is still " +
  "queued locally. Nothing has been lost, but nothing is in review either, and " +
  "the hours only start counting once the reviewer sees it.";

const LONG_NOTE = [
  "The build log is good. Three things before this can be approved.",
  "",
  "1. There is no README, and the guidelines want one.",
  "2. The demo link 404s for me — check the deploy.",
  "3. The hours look inflated against the commit dates.",
  "",
  "None of this is fatal. Fix it, send it again, and I will re-read it.",
].join("\n");

describe("the envelope in the card's corner", () => {
  it("does not exist when there is nothing to show", () => {
    const html = card(project());
    expect(html).not.toContain("boarding-notif-btn");
    expect(html).not.toContain("boarding-notif-count");
    // Not a disabled or an empty one: with no outcome and no messages there is
    // no corner row either, so a quiet draft is exactly what it always was.
    expect(html).not.toContain("boarding-badge-row");
  });

  it("counts what is waiting and names it", () => {
    const html = card(project({ ariSendError: "Ari is down." }));
    expect(html).toContain("boarding-notif-btn");
    expect(html).toContain(
      'aria-label="1 message for Kyoumi: Not sent for review"',
    );
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toMatch(/boarding-notif-count[^>]*>1</);
  });

  it("enumerates every notification rather than only counting them", () => {
    const html = card(
      project({
        ariSendError: "Ari is down.",
        submissionStatus: "REJECTED",
        ariDecision: "changes",
        reviewReason: LONG_NOTE,
      }),
    );
    expect(html).toContain(
      "2 messages for Kyoumi: Not sent for review; " +
        "Changes requested — what the reviewer wrote",
    );
    expect(html).toMatch(/boarding-notif-count[^>]*>2</);
  });

  it("is red only when something actually failed", () => {
    expect(
      card(project({ ariSendError: "Ari is down." })).includes(
        'data-tone="alert"',
      ),
    ).toBe(true);
    expect(
      card(
        project({
          submissionStatus: "REJECTED",
          reviewReason: "Not yet.",
        }),
      ).includes('data-tone="alert"'),
    ).toBe(false);
  });

  it("keeps the reviewer's note reachable, and drops the old card link", () => {
    const html = card(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE }),
    );
    expect(html).toContain("boarding-notif-btn");
    expect(html).not.toContain("boarding-note-link");
    expect(html).not.toContain("read the reviewer");
  });

  it("leaves the decision marker on the card itself, in words", () => {
    // Deliberate, and argued in boarding-pass.css: the one notification that
    // must not go behind a 30px stamp, because R11's failure mode is a maker
    // who never learns a decision landed.
    const html = card(
      project({ submissionStatus: "REJECTED", reviewReason: "Not yet." }),
    );
    expect(html).toContain("boarding-awaiting");
    expect(html).toContain("the reviewer came back on this");
  });
});

describe("the card's height does not depend on what the server said", () => {
  // ACCEPTED rather than REJECTED: it is the only status a project can hold with
  // both an ariSendError and a unifiedError, and it is the status where the
  // inline decision marker is legitimately absent — that marker is the one
  // deliberate exception, and it gets its own test below.
  const base = flow(card(project()));

  it("is byte-identical with no notification, one, and three", () => {
    const one = flow(card(project({ ariSendError: LONG_ERROR })));
    const three = flow(
      card(
        project({
          submissionStatus: "ACCEPTED",
          ariSendError: LONG_ERROR,
          unifiedError: LONG_ERROR,
          reviewReason: LONG_NOTE,
        }),
      ),
    );
    expect(one).toBe(base);
    expect(three).toBe(base);
  });

  it("renders the decision marker at the same size for a two-word reason and a 2000-character one", () => {
    // The one server-driven string still in the flow is a fixed sentence, so this
    // is the whole of its height contribution and it cannot move. If someone
    // swaps it for the reason text, the two markups diverge and this fails.
    const short = card(
      project({ submissionStatus: "REJECTED", reviewReason: "No." }),
    );
    const long = card(
      project({
        submissionStatus: "REJECTED",
        reviewReason: LONG_NOTE.repeat(4),
      }),
    );
    const marker = (html: string) =>
      html.match(/<p class="boarding-awaiting">[\s\S]*?<\/p>/)?.[0];
    expect(marker(short)).toBeDefined();
    expect(marker(long)).toBe(marker(short));
  });

  it("keeps every server string out of the card", () => {
    // The card names the fault; it does not print it. Both strings are long
    // enough that if either were in the flow the card would be visibly taller,
    // and this fails the moment one is put back.
    const html = card(
      project({
        ariSendError: LONG_ERROR,
        unifiedError: LONG_ERROR,
        submissionStatus: "ACCEPTED",
        reviewReason: LONG_NOTE,
      }),
    );
    expect(html).not.toContain("Ari returned 503");
    expect(html).not.toContain("There is no README");
    expect(html).not.toContain("Ari is down.");
  });

  it("keeps the height claim honest in CSS, not just in markup", () => {
    // A source assertion, and deliberately narrow: the envelope's 44px target
    // only costs zero height because it is bled into the corner row's own
    // padding and margin. Delete the negative block margins and every flagged
    // card grows by 24px while this still passes.
    const css = readFileSync(new URL("./boarding-pass.css", import.meta.url), "utf8");
    const rule = css.match(/\.boarding-notif-btn \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(rule).toContain("margin: -12px");
    expect(rule).toContain("height: 44px");

    // And nothing in the sheet may clip, clamp or ellipsise. R10's original fix
    // was that the note is real text; a truncation here would bring it back.
    const sheetRules = css.match(/\.boarding-notif[\w-]*(?:[^{]*)\{[^}]*\}/g) ?? [];
    expect(sheetRules.length).toBeGreaterThan(5);
    for (const r of sheetRules) {
      expect(r).not.toContain("line-clamp");
      expect(r).not.toContain("text-overflow");
      expect(r).not.toContain("overflow: hidden");
    }
  });
});

describe("the message sheet", () => {
  it("has nothing to show when the card has nothing to show", () => {
    expect(collectNotices(project(), IDLE)).toEqual([]);
    expect(sheet([])).toContain("Nothing waiting on this ticket any more.");
  });

  it("carries the reviewer's note as real text in ordinary flow", () => {
    const notices = collectNotices(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE }),
      state({ outcome: "Changes requested" }),
    );
    const html = sheet(notices);
    // Verbatim, line breaks and all — no ellipsis, no title attribute, no CSS
    // generated content, no `truncated` flag bolted on afterwards.
    expect(html).toContain(LONG_NOTE.replace(/&/g, "&amp;"));
    expect(html).not.toContain("…");
    expect(html).not.toContain("title=");
    // R10: the note still ships with the next step attached.
    expect(html).toContain("Change whatever you want and send the project again");
  });

  it("keeps the retry action, and its pending state", () => {
    const p = project({ ariSendError: LONG_ERROR });
    const idle = sheet(collectNotices(p, IDLE));
    expect(idle).toContain("boarding-notif-action");
    expect(idle).toContain("Retry sending to Ari");
    expect(idle).not.toContain("disabled");

    const busy = sheet(collectNotices(p, state({ retryPending: true })));
    expect(busy).toContain("Sending…");
    expect(busy).toContain("disabled");
  });

  it("wires the retry to the card's own handler", () => {
    let pressed = 0;
    const onClick = collectNotices(project({ ariSendError: "x" }), {
      ...IDLE,
      onRetry: () => {
        pressed += 1;
      },
    })[0]!.action as React.ReactElement<{ onClick: () => void }>;
    onClick.props.onClick();
    expect(pressed).toBe(1);
  });

  it("shows a failed retry next to the fault that caused it", () => {
    const html = sheet(
      collectNotices(project({ ariSendError: LONG_ERROR }), {
        ...IDLE,
        retryError: "Still could not send that one.",
      }),
    );
    expect(html).toContain("Still could not send that one.");
    expect(html).toContain("boarding-notif-fresh");
  });

  it("gives the approved-but-unpushed fault no retry to offer", () => {
    const notices = collectNotices(
      project({ submissionStatus: "ACCEPTED", unifiedError: "Airtable 404." }),
      IDLE,
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]!.action).toBeUndefined();
    expect(sheet(notices)).toContain("Your credits are yours either way");
  });

  it("orders faults before the decision, and the decision before receipts", () => {
    const notices = collectNotices(
      project({
        ariSendError: "Ari is down.",
        submissionStatus: "REJECTED",
        reviewReason: "Not yet.",
      }),
      state({ cutOk: "Submitted and queued." }),
    );
    expect(notices.map((n) => n.key)).toEqual(["ari-send", "review", "cut-ok"]);
  });
});