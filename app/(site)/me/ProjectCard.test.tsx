import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ProjectCard, { SubmitReceipt, type ProjectCardData } from "./ProjectCard";
import {
  collectAllNotices,
  collectNotices,
  noticeSummary,
  noticeTotal,
  type NoticeProject,
} from "./noticeModel";
import MessageEnvelope, { MessageList } from "./MessageEnvelope";

// There is no DOM in this suite — no happy-dom, no testing-library — because the
// repo has never had one and adding one is not a thing a UI change should do.
// So the sheet, which only exists behind a click, is rendered through its own
// exported pieces, and the card is rendered as the server sends it. That is
// enough for the two invariants that matter and that a screenshot cannot prove:
// that the card's height cannot depend on what the server said, and that the
// reviewer's note is still real text in ordinary flow.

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

const card = (p: ProjectCardData) => renderToStaticMarkup(<ProjectCard project={p} />);

/** Everything allowed to sit in the card's flow: its content block, taken whole. */
function flow(html: string): string {
  const start = '<div class="boarding-content">';
  const end = '<div class="boarding-links">';
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  return html.slice(from + start.length, to);
}

/** The envelope's own markup. It renders nothing when there is nothing to say. */
const envelope = (projects: NoticeProject[]) =>
  renderToStaticMarkup(<MessageEnvelope groups={collectAllNotices(projects)} />);

/** The sheet's contents, which only exist behind a click. */
const sheet = (projects: NoticeProject[]) =>
  renderToStaticMarkup(
    <MessageList groups={collectAllNotices(projects)} retrying={null} retryResult={null} onRetry={() => {}} />,
  );

/** Depth-first search of a server-rendered tree for the first <button>. */
type El = React.ReactElement<{ className?: string; children?: React.ReactNode; onClick?: () => void }>;

function findButton(node: React.ReactNode): El {
  if (Array.isArray(node)) {
    for (const child of node) {
      try {
        return findButton(child);
      } catch {
        // keep looking
      }
    }
    throw new Error("no button in this subtree");
  }
  if (!node || typeof node !== "object" || !("props" in node)) {
    throw new Error("no button in this subtree");
  }
  const el = node as El;
  if (el.type === "button") return el;
  return findButton(el.props.children);
}

// Deliberately apostrophe-free: React escapes `'` to `&#x27;` in the markup, and
// this suite has no DOM to read textContent from, so a contraction in an expected
// string is a false failure rather than a real one.
const STILL_COULDNT_SEND = "Still could not send that one. Nothing is lost.";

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

describe("the page envelope", () => {
  it("does not exist when there is nothing to report", () => {
    // Not a disabled or an empty one: the button is not in the DOM at all, so a
    // maker with no messages has no affordance to wonder about.
    expect(envelope([])).toBe("");
    expect(envelope([project()])).toBe("");
  });

  it("counts what is waiting and names it, and says which project each belongs to", () => {
    const html = envelope([
      project({ ariSendError: "Ari is down." }),
      project({
        id: "p_setsuna",
        title: "Setsuna",
        submissionStatus: "REJECTED",
        ariDecision: "changes",
        reviewReason: LONG_NOTE,
      }),
    ]);
    expect(html).toContain("me-envelope-btn");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toMatch(/me-envelope-count[^>]*>2</);
    // Enumerates, does not merely count, and attributes each message to its
    // project — "2 messages" tells a screen-reader user a control exists and
    // nothing about what is behind it.
    expect(html).toContain(
      "2 messages: Kyoumi — Not sent for review; Setsuna — Changes requested — what the reviewer wrote",
    );
  });

  it("is red only when something actually failed", () => {
    expect(envelope([project({ ariSendError: "Ari is down." })])).toContain(
      'data-tone="alert"',
    );
    const decided = envelope([
      project({ submissionStatus: "REJECTED", reviewReason: "Not yet." }),
    ]);
    expect(decided).toContain('data-tone="attention"');
    expect(decided).not.toContain('data-tone="alert"');
  });

  it("uses the singular for one message", () => {
    expect(noticeSummary(collectAllNotices([project({ ariSendError: "x" })]))).toContain(
      "1 message: Kyoumi — Not sent for review",
    );
  });
});

describe("the card's height does not depend on what the server said", () => {
  // ACCEPTED rather than REJECTED: it is the only status a project can hold with
  // both an ariSendError and a unifiedError, and it is the status where the
  // inline decision marker is legitimately absent — that marker is the one
  // deliberate exception, and it gets its own test below. All three cases share
  // that status so the badge row is present in each and cannot be what is being
  // compared; a card's status is a fact about its submission, not a message.
  const base = flow(card(project({ submissionStatus: "ACCEPTED" })));

  it("is byte-identical with no notification, one, and three", () => {
    const one = flow(card(project({ submissionStatus: "ACCEPTED", ariSendError: LONG_ERROR })));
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

  it("and on a draft, which has no badge row at all", () => {
    // The other half: a DRAFT has no outcome, so no badge row, and the same
    // three message counts have to be identical to each other there too.
    const draft = flow(card(project()));
    expect(flow(card(project({ ariSendError: LONG_ERROR })))).toBe(draft);
    expect(
      flow(
        card(
          project({
            ariSendError: LONG_ERROR,
            unifiedError: LONG_ERROR,
            reviewReason: LONG_NOTE,
          }),
        ),
      ),
    ).toBe(draft);
  });

  it("no longer carries a per-card envelope at all", () => {
    // The reason the three cases above can be compared byte-for-byte: nothing in
    // a card reads a notice any more, not even a count. The affordance moved a
    // page away, so the card's markup does not vary with its message count.
    for (const p of [
      project({ submissionStatus: "ACCEPTED" }),
      project({ submissionStatus: "ACCEPTED", ariSendError: LONG_ERROR }),
      project({
        submissionStatus: "ACCEPTED",
        ariSendError: LONG_ERROR,
        unifiedError: LONG_ERROR,
      }),
    ]) {
      const html = card(p);
      expect(html).not.toContain("me-envelope");
      expect(html).not.toContain("boarding-notif-btn");
    }
  });

  it("renders the decision marker at the same size for a two-word reason and a 2000-character one", () => {
    // The one server-driven string still in the flow is a fixed sentence, so this
    // is the whole of its height contribution and it cannot move. If someone
    // swaps it for the reason text, the two markups diverge and this fails.
    const short = card(project({ submissionStatus: "REJECTED", reviewReason: "No." }));
    const long = card(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE.repeat(4) }),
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
    // A source assertion on the one rule that could put a card's height back at
    // the mercy of a message count: the badge row is now a single 20px badge, so
    // there must be no negative-margin bleed left over from the per-card
    // envelope's 44px target.
    const css = readFileSync(new URL("./boarding-pass.css", import.meta.url), "utf8");
    expect(css).not.toContain(".boarding-notif-btn");
    expect(css).not.toContain(".boarding-notif-stamp");
    expect(css).not.toContain(".boarding-notif-count");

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

  it("gives the envelope a 44px target and the focus ring globals.css already uses", () => {
    const css = readFileSync(new URL("./message-envelope.css", import.meta.url), "utf8");
    const btn = css.match(/\.me-envelope-btn \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(btn).toContain("width: 44px");
    expect(btn).toContain("height: 44px");
    const ring = css.match(/\.me-envelope-btn:focus-visible \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(ring).toContain("outline: 3px solid var(--govuk-focus)");
    expect(ring).toContain("box-shadow: 0 0 0 2px var(--govuk-black)");
  });
});

describe("the notice model", () => {
  it("has nothing to show for a quiet ticket", () => {
    expect(collectNotices(project())).toEqual([]);
    expect(collectAllNotices([project()])).toEqual([]);
    expect(noticeTotal([])).toBe(0);
  });

  it("carries the reviewer's note verbatim, with the next step attached", () => {
    const notices = collectNotices(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE }),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]!.key).toBe("review");
    expect(notices[0]!.tone).toBe("attention");
    const review = notices[0] as Extract<(typeof notices)[number], { key: "review" }>;
    // Verbatim, line breaks and all — no ellipsis, no title attribute, no CSS
    // generated content, no `truncated` flag bolted on afterwards.
    expect(review.note).toBe(LONG_NOTE);
    // R10: the note still ships with the next step attached.
    expect(review.nextStep).toContain(
      "Change whatever you want and send the project again",
    );
  });

  it("still files a decision the reviewer left no note on", () => {
    // R10 again, from the other side: a decision with nothing to read is still a
    // message, and filing a maker with a decision and no words is the failure.
    const notices = collectNotices(project({ submissionStatus: "REJECTED" }));
    expect(notices).toHaveLength(1);
    expect(notices[0]!.head).toBe("Rejected — no note left");
  });

  it("orders faults before the decision", () => {
    const notices = collectNotices(
      project({
        ariSendError: "Ari is down.",
        unifiedError: "Airtable 404.",
        submissionStatus: "REJECTED",
        reviewReason: "Not yet.",
      }),
    );
    expect(notices.map((n) => n.key)).toEqual(["ari-send", "unified", "review"]);
  });

  it("marks only the Ari fault retryable", () => {
    // The retry moved to the page sheet, so what matters is that the model says
    // which faults a retry can clear. Only ariSendError can: every Unified
    // refusal is a data- or Airtable-side problem and would fail identically.
    const notices = collectNotices(
      project({ ariSendError: "down", unifiedError: "404" }),
    );
    expect(notices.find((n) => n.key === "ari-send")).toMatchObject({ retry: true });
    expect(notices.find((n) => n.key === "unified")).toMatchObject({ retry: false });
  });

  it("holds no transient state at all", () => {
    // The load-bearing property of the split. A submit receipt and a retry
    // result are produced by a click the maker made seconds ago and are true
    // only for them; a model that collected them on the server would either be
    // empty on the next page load or would need the click's context passed into
    // a pure function, which is the coupling this is avoiding.
    const notices = collectNotices(
      project({ ariSendError: "down", submissionStatus: "REJECTED", reviewReason: "x" }),
    );
    expect(notices.map((n) => n.key)).not.toContain("cut-ok");
    expect(notices.map((n) => n.key)).not.toContain("cut-error");
    expect(notices.map((n) => n.key)).not.toContain("retry-ok");
  });

  it("groups by project, in the order it was given", () => {
    const groups = collectAllNotices([
      project({ ariSendError: "down" }),
      project({ id: "p_quiet", title: "Quiet" }),
      project({ id: "p_setsuna", title: "Setsuna", unifiedError: "404" }),
    ]);
    expect(groups.map((g) => g.title)).toEqual(["Kyoumi", "Setsuna"]);
    expect(noticeTotal(groups)).toBe(2);
  });
});

describe("the message sheet", () => {
  it("files every message under a project title", () => {
    // R11's failure mode, tested: a maker who cannot tell which ticket a message
    // belongs to ends up DMing the orgs.
    const html = sheet([
      project({ ariSendError: "down" }),
      project({
        id: "p_setsuna",
        title: "Setsuna",
        submissionStatus: "REJECTED",
        ariDecision: "changes",
        reviewReason: LONG_NOTE,
      }),
    ]);
    expect(html).toContain("me-envelope-project");
    expect(html).toContain("Kyoumi");
    expect(html).toContain("Setsuna");
    expect(html).toContain('aria-label="Messages for Setsuna"');
  });

  it("carries the reviewer's note verbatim, with the next step", () => {
    const html = sheet([
      project({ submissionStatus: "REJECTED", ariDecision: "changes", reviewReason: LONG_NOTE }),
    ]);
    // No ellipsis, no title attribute, no CSS-generated content.
    expect(html).toContain(LONG_NOTE);
    expect(html).not.toContain("…");
    expect(html).not.toContain("title=");
    expect(html).toContain("Change whatever you want and send the project again");
  });

  it("says so when there is nothing left", () => {
    expect(sheet([])).toContain("Nothing waiting on your tickets any more.");
  });

  it("prints a refused Unified push beside the reassurance that credits are safe", () => {
    const html = sheet([
      project({ submissionStatus: "ACCEPTED", unifiedError: "Airtable 404." }),
    ]);
    expect(html).toContain("Airtable 404.");
    expect(html).toContain("Your credits are yours either way");
  });
});

describe("the retry", () => {
  it("lives in the page sheet and names the project it is retrying", () => {
    // `retryAriSendAction` takes projectId off the FormData and does not care
    // which component calls it, so it moved with the button. What had to change
    // with it is the wording: the sheet lists every ticket at once, so a button
    // reading only "Retry sending to Ari" would not say which one it is about.
    const html = sheet([project({ ariSendError: "down" })]);
    expect(html).toContain("boarding-notif-action");
    expect(html).toContain("Retry sending Kyoumi to Ari");
  });

  it("passes the group's own projectId to the handler", () => {
    // Walked off the React tree rather than clicked: this suite has no DOM, and
    // the value that matters is the one `retryAriSendAction` reads back out of
    // its FormData — the wrong id would silently retry somebody else's ticket or
    // no ticket at all.
    let pressed: string | undefined;
    const tree = MessageList({
      groups: collectAllNotices([
        project({ id: "p_setsuna", title: "Setsuna", ariSendError: "down" }),
      ]),
      retrying: null,
      retryResult: null,
      onRetry: (id: string) => {
        pressed = id;
      },
    }) as React.ReactElement;
    const button = findButton(tree);
    expect(button.props.className).toBe("boarding-notif-action");
    button.props.onClick?.();
    expect(pressed).toBe("p_setsuna");
  });

  it("disables itself while in flight and says so", () => {
    const html = renderToStaticMarkup(
      <MessageList
        groups={collectAllNotices([project({ ariSendError: "down" })])}
        retrying="p_kyoumi"
        retryResult={null}
        onRetry={() => {}}
      />,
    );
    // "Sending Kyoumi to Ari…", not a bare "Sending…": the sheet lists every
    // ticket, so a pending label with no project in it says nothing about which
    // one is busy.
    expect(html).toContain("Sending Kyoumi to Ari…");
    expect(html).toContain("disabled");
  });

  it("still names the project while it is in flight", () => {
    const html = renderToStaticMarkup(
      <MessageList
        groups={collectAllNotices([project({ title: "Kyoumi", ariSendError: "down" })])}
        retrying="p_kyoumi"
        retryResult={null}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain("Sending Kyoumi to Ari…");
  });

  it("shows a failed retry inside the fault that caused it", () => {
    const html = renderToStaticMarkup(
      <MessageList
        groups={collectAllNotices([project({ ariSendError: LONG_ERROR })])}
        retrying={null}
        retryResult={{
          projectId: "p_kyoumi",
          projectTitle: "Kyoumi",
          error: STILL_COULDNT_SEND,
          ok: null,
        }}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain(STILL_COULDNT_SEND);
    expect(html).toContain("boarding-notif-fresh");
    // And it does not stand in for the fault, because the fault is still there.
    expect(html).toContain("Not sent for review");
  });

  it("offers nothing to retry on a Unified fault", () => {
    const html = sheet([
      project({ submissionStatus: "ACCEPTED", unifiedError: "Airtable 404." }),
    ]);
    expect(html).not.toContain("boarding-notif-action");
  });

  it("is absent from the card entirely", () => {
    const html = card(project({ ariSendError: LONG_ERROR }));
    expect(html).not.toContain("Retry sending");
    expect(html).not.toContain("boarding-notif-action");
  });

  it("is announced by a role=status region that is empty on mount", () => {
    // The half of the announcement story that has to survive the move: the
    // static notices are enumerated in the button's name, and only an
    // action-derived result — here a failed retry — is spoken, because a live
    // region that already has content when the server renders it is silent.
    const html = envelope([project({ ariSendError: "down" })]);
    expect(html).toMatch(/<p class="sr-only" role="status"><\/p>/);
  });
});

describe("the submit receipt", () => {
  it("is not in the envelope's model", () => {
    // The judgement call, pinned as a test so it cannot be undone by accident:
    // the receipt belongs where the submit was made. See SubmitReceipt.
    const notices = collectNotices(project({ submissionStatus: "SUBMITTED" }));
    expect(notices.map((n) => n.key)).not.toContain("cut-ok");
  });

  it("is spoken by the card's live region, which is empty on mount", () => {
    // `spoken` is [cutError, cutOk] joined — empty on first paint, filled after
    // the submit resolves, which is the case that announces. A live region that
    // already has content when the server renders it is silent.
    const html = card(project());
    expect(html).toMatch(/<p class="sr-only" role="status"><\/p>/);
    // Nothing in the card's flow renders the receipt either: it is client state.
    expect(html).not.toContain("boarding-submitted");
  });

  it("prints in the submit dialog, at the size the action was taken at", () => {
    const html = renderToStaticMarkup(<SubmitReceipt ok="Submitted. Ari is now reviewing your project." />);
    expect(html).toContain("boarding-submitted");
    expect(html).toContain("Submitted");
    expect(html).toContain("Ari is now reviewing your project.");
  });
});

/** The submission notice's project slice, used by the type-only checks above. */
export type _NoticeProject = NoticeProject;