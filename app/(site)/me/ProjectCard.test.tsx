import { describe, expect, it, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ProjectCard, { SubmitReceipt, type ProjectCardData } from "./ProjectCard";
import {
  collectAllNotices,
  collectNotices,
  noticeSummary,
  outcomeFor,
  outcomeVariantFor,
  noticeTotal,
  type NoticeProject,
} from "./noticeModel";
import MessageEnvelope, { MessageList } from "./MessageEnvelope";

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
    creditsAwarded: null,
    ariDecision: null,
    unifiedError: null,
    journalEntries: [],
    ...over,
  };
}

const card = (p: ProjectCardData) => renderToStaticMarkup(<ProjectCard project={p} />);

function flow(html: string): string {
  const start = '<div class="boarding-content">';
  const end = '<div class="boarding-links">';
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  return html.slice(from + start.length, to);
}

const envelope = (projects: NoticeProject[]) =>
  renderToStaticMarkup(<MessageEnvelope groups={collectAllNotices(projects)} />);

const sheet = (projects: NoticeProject[]) =>
  renderToStaticMarkup(
    <MessageList groups={collectAllNotices(projects)} retrying={null} retryResult={null} onRetry={() => {}} />,
  );

type El = React.ReactElement<{
  className?: string;
  children?: React.ReactNode;
  onClick?: () => void;
  render?: React.ReactElement;
}>;

// The buttons are shadcn Buttons that render a native button through the render prop,
// so the element that carries onClick is the wrapper, not the "button" element itself.
function findButton(node: React.ReactNode): El {
  if (Array.isArray(node)) {
    for (const child of node) {
      try {
        return findButton(child);
      } catch {
      }
    }
    throw new Error("no button in this subtree");
  }
  if (!node || typeof node !== "object" || !("props" in node)) {
    throw new Error("no button in this subtree");
  }
  const el = node as El;
  if (el.type === "button") return el;
  if (el.props.render?.type === "button" && el.props.onClick) return el;
  return findButton(el.props.children);
}

const STILL_COULDNT_SEND = "Still could not send that one. Nothing is lost.";

const LONG_ERROR =
  "Ari returned 503 for three consecutive attempts and the submission is still " +
  "queued locally. Nothing has been lost, but nothing is in review either, and " +
  "the hours only start counting once the reviewer sees it.";

const LONG_NOTE = [
  "The build log is good. Three things before this can be approved.",
  "",
  "1. There is no README, and the guidelines want one.",
  "2. The demo link 404s for me, check the deploy.",
  "3. The hours look inflated against the commit dates.",
  "",
  "None of this is fatal. Fix it, send it again, and I will re-read it.",
].join("\n");

describe("the page envelope", () => {
  it("does not exist when there is nothing to report", () => {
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
    // The trigger sits beside the ship button and copies its style, so the count
    // rides in the accessible name and nothing depends on colour alone.
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain(">Inbox<");
    expect(html).not.toMatch(/>\s*2\s*</);
    expect(html).toContain("bg-govuk-green");
    expect(html).not.toContain("mail.");
    expect(html).not.toContain("<img");
    expect(html).toContain(
      'aria-label="2 messages: Kyoumi: Not sent; Setsuna: Changes requested"',
    );
  });

  it("matches the ship button: square green, no icon", () => {
    const html = envelope([project({ ariSendError: "Ari is down." })]);
    expect(html).toContain("<button");
    expect(html).toContain('type="button"');
    expect(html).toContain(">Inbox<");
    expect(html).toContain("rounded-none");
    expect(html).toContain("hover:bg-govuk-green-dark");
    expect(html).not.toContain("mail.");
    expect(html).not.toContain("<img");
  });

  it("uses the singular for one message", () => {
    expect(noticeSummary(collectAllNotices([project({ ariSendError: "x" })]))).toContain(
      "1 message: Kyoumi: Not sent",
    );
  });
});

describe("the card's height does not depend on what the server said", () => {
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

  // The card used to print "the reviewer came back on this" on every rejected
  // project, which put a second copy of the reviewer's news above the ticket badge
  // and made the grid jump with the length of the note. Nothing on the card now
  // varies with the reason, and the reason itself is shown in the inbox instead.
  it("does not restate the reviewer's news on the card", () => {
    const html = card(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE.repeat(4) }),
    );
    expect(html).not.toContain("boarding-awaiting");
    expect(html).not.toContain("came back on this");
    expect(html).not.toContain(LONG_NOTE);
  });

  it("carries no reviewer text on the card at any length", () => {
    const short = card(project({ submissionStatus: "REJECTED", reviewReason: "No." }));
    const long = card(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE.repeat(4) }),
    );
    expect(short).toBe(long);
  });

  it("keeps every server string out of the card", () => {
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
    const css = readFileSync(new URL("./boarding-pass.css", import.meta.url), "utf8");
    expect(css).not.toContain(".boarding-notif-btn");
    expect(css).not.toContain(".boarding-notif-stamp");
    expect(css).not.toContain(".boarding-notif-count");

    const sheetRules = css.match(/\.boarding-notif[\w-]*(?:[^{]*)\{[^}]*\}/g) ?? [];
    expect(sheetRules.length).toBeGreaterThan(5);
    for (const r of sheetRules) {
      expect(r).not.toContain("line-clamp");
      expect(r).not.toContain("text-overflow");
      expect(r).not.toContain("overflow: hidden");
    }
  });

  // The popup is the paper ticket sheet the journal uses, not the generic dialog, so
  // the inbox reads as part of the same set of popups.
  it("opens on the paper ticket sheet, the same one the journal uses", () => {
    const src = readFileSync(new URL("./MessageEnvelope.tsx", import.meta.url), "utf8");
    expect(src).toContain("TicketDialog");
    expect(src).toContain('variant="paper"');
    expect(src).toContain("game-popup-backdrop");
    expect(src).not.toContain("DialogContent");
    expect(src).not.toContain("components/ui/dialog");
  });

  // The sheet caps its own height and scrolls, which is why the list does not need
  // its own overflow wrapper to be reachable on a long inbox.
  it("relies on the shared sheet for scrolling, and keeps its own list scrollable-free", () => {
    const css = readFileSync(new URL("../../globals.css", import.meta.url), "utf8");
    const sheet = css.match(/\.gl-modal \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(sheet).toContain("max-height: 90vh");
    expect(sheet).toContain("overflow-y: auto");
  });
});

describe("the notice model", () => {
  it("has nothing to show for a quiet ticket", () => {
    expect(collectNotices(project())).toEqual([]);
    expect(collectAllNotices([project()])).toEqual([]);
    expect(noticeTotal([])).toBe(0);
  });

  // The card badge stays "In review" for a SUBMITTED row. A send failure is
  // reported on the tear-off stub instead, which is the part of the ticket that
  // gets torn off to send it, so the badge keeps meaning one thing.
  it("keeps one meaning for the card badge", () => {
    expect(outcomeFor(project({ submissionStatus: "SUBMITTED" }))).toBe("In review");
    expect(outcomeFor(project({ submissionStatus: "ACCEPTED" }))).toBe("Approved");
    expect(outcomeVariantFor(project({ submissionStatus: "SUBMITTED" }))).toBe("outline");
  });

  it("carries the reviewer's note verbatim, with the next step attached", () => {
    const notices = collectNotices(
      project({ submissionStatus: "REJECTED", reviewReason: LONG_NOTE }),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]!.key).toBe("review");
    expect(notices[0]!.tone).toBe("attention");
    const review = notices[0] as Extract<(typeof notices)[number], { key: "review" }>;
    expect(review.detail).toBe(LONG_NOTE);
    expect(review.nextStep).toContain("Edit the project, then send it again");
  });

  it("still files a decision the reviewer left no note on", () => {
    const notices = collectNotices(project({ submissionStatus: "REJECTED" }));
    expect(notices).toHaveLength(1);
    const review = notices[0] as Extract<(typeof notices)[number], { key: "review" }>;
    expect(review.label).toBe("Rejected");
    expect(review.detail).toBeNull();
  });

  it("asks for an edit only when there is something to edit", () => {
    const rejected = collectNotices(project({ submissionStatus: "REJECTED" }));
    const accepted = collectNotices(
      project({
        submissionStatus: "ACCEPTED",
        reviewReason: "Good notes, ship it.",
        creditsAwarded: 10,
      }),
    );
    const rejectedReview = rejected[0] as Extract<
      (typeof rejected)[number],
      { key: "review" }
    >;
    const acceptedReview = accepted[0] as Extract<
      (typeof accepted)[number],
      { key: "review" }
    >;
    expect(rejectedReview.action).toBe("edit");
    expect(acceptedReview.action).toBe("none");
  });

  it("orders faults before the decision", () => {
    const notices = collectNotices(
      project({
        ariSendError: "Ari is down.",
        unifiedError: "Airtable 404.",
        submissionStatus: "ACCEPTED",
        creditsAwarded: 100,
        reviewReason: "Not yet.",
      }),
    );
    expect(notices.map((n) => n.key)).toEqual(["ari-send", "unified", "review"]);
  });

  it("marks only the Ari fault retryable", () => {
    const notices = collectNotices(
      project({ ariSendError: "down", unifiedError: "404", submissionStatus: "ACCEPTED" }),
    );
    expect(notices.find((n) => n.key === "ari-send")).toMatchObject({ retry: true });
    expect(notices.find((n) => n.key === "unified")).toMatchObject({ retry: false });
  });

  it("holds no transient state at all", () => {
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
      project({ id: "p_setsuna", title: "Setsuna", unifiedError: "404", submissionStatus: "ACCEPTED" }),
    ]);
    expect(groups.map((g) => g.title)).toEqual(["Kyoumi", "Setsuna"]);
    expect(noticeTotal(groups)).toBe(2);
  });
});

describe("the message sheet", () => {
  it("files every message under a project title", () => {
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
    expect(html).toContain("mi-project");
    expect(html).toContain("Kyoumi");
    expect(html).toContain("Setsuna");
  });

  it("carries the reviewer's note verbatim, with the next step", () => {
    const html = sheet([
      project({ submissionStatus: "REJECTED", ariDecision: "changes", reviewReason: LONG_NOTE }),
    ]);
    expect(html).toContain(LONG_NOTE);
    expect(html).not.toContain("…");
    expect(html).not.toContain("title=");
    expect(html).toContain("Edit the project, then send it again");
  });

  it("says so when there is nothing left", () => {
    expect(sheet([])).toContain("You have no messages.");
  });

  // The reassurance is only true when credits actually settled. It used to print
  // unconditionally, so a maker whose award never landed was told their money was safe.
  it("says credits are safe only when they were awarded", () => {
    const settled = sheet([
      project({
        submissionStatus: "ACCEPTED",
        unifiedError: "Airtable 404.",
        creditsAwarded: 552,
      }),
    ]);
    expect(settled).toContain("Airtable 404.");
    expect(settled).toContain("Your credits are yours.");

    const notSettled = sheet([
      project({ submissionStatus: "ACCEPTED", unifiedError: "Airtable 404." }),
    ]);
    expect(notSettled).toContain("Airtable 404.");
    expect(notSettled).toContain("We have not paid this out yet.");
    expect(notSettled).not.toContain("Your credits are yours.");
  });

  // A rejected project's Unified error only says it is not an accepted final, which
  // is the rejection restated. It was also headed "Approved", on a rejection.
  it("does not raise a Unified notice for a rejected project", () => {
    const html = sheet([
      project({
        submissionStatus: "REJECTED",
        ariDecision: "rejected",
        unifiedError: "Only ACCEPTED finals go to the YSWS Project Submission table.",
      }),
    ]);
    expect(html).not.toContain("Approved, but not in the programme database");
    expect(html).not.toContain("Only ACCEPTED finals");
  });
});

describe("the retry", () => {
  it("lives in the page sheet and names the project it is retrying", () => {
    const html = sheet([project({ ariSendError: "down" })]);
    expect(html).toContain("Try sending Kyoumi again");
  });

  it("passes the group's own projectId to the handler", () => {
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
    expect(html).toContain("Sending Kyoumi");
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
    expect(html).toContain("Sending Kyoumi");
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
    expect(html).toContain("mi-detail");
    expect(html).toContain("Not sent");
  });

  it("stands in for the fault when the retry works, so the sheet does not empty itself", () => {
    const after = renderToStaticMarkup(
      <MessageList
        groups={[]}
        retrying={null}
        retryResult={{
          projectId: "p_kyoumi",
          projectTitle: "Kyoumi",
          error: null,
          ok: "Sent to Ari. Review is underway.",
        }}
        onRetry={() => {}}
      />,
    );
    expect(after).toContain("Kyoumi");
    expect(after).toContain("Sent to Ari");
    expect(after).toContain("Sent to Ari. Review is underway.");
    expect(after).not.toContain("You have no messages.");
    expect(after).not.toContain("Try sending");
  });

  it("offers nothing to retry on a Unified fault", () => {
    const html = sheet([
      project({ submissionStatus: "ACCEPTED", unifiedError: "Airtable 404." }),
    ]);
    expect(html).not.toContain("Try sending");
  });

  it("is absent from the card entirely", () => {
    const html = card(project({ ariSendError: LONG_ERROR }));
    expect(html).not.toContain("Retry sending");
    expect(html).not.toContain("boarding-notif-action");
  });

  it("is announced by a role=status region that is empty on mount", () => {
    const html = envelope([project({ ariSendError: "down" })]);
    expect(html).toMatch(/<p class="sr-only" role="status"><\/p>/);
  });
});

describe("the tracked hours", () => {
  const tracked = (html: string) =>
    html.match(/<p class="boarding-tracked">[\s\S]*?<\/p>/)?.[0];

  async function cardWithStats(
    seconds: Record<string, number>,
    names: string[],
  ): Promise<string> {
    const stats = new Map<string, { totalSeconds: number; topLanguage: string }>();
    for (const name of names) {
      stats.set(name, { totalSeconds: seconds[name] ?? 0, topLanguage: "TypeScript" });
    }
    mock.module("@/lib/hackatime", () => ({
      getLinkedAccount: async () => ({ hackatimeUid: "ht_1", accessToken: "t" }),
      getProjectStatsMap: async () => stats,
    }));
    const { attachHackatimeStats } = await import("./projectData");
    const [withStats] = await attachHackatimeStats(
      [project({ hackatimeProjects: names })],
      "u_1",
    );
    return card(withStats!);
  }

  it("keeps the minutes Hackatime reported, in the data layer not just the card", async () => {
    const html = await cardWithStats({ kyoumi: 31152 }, ["kyoumi"]);
    expect(tracked(html)).toContain("8h 39m");
    expect(tracked(html)).not.toContain(">8h<");
  });

  it("carries the minutes of a 10.7 hour project into the card", async () => {
    const html = await cardWithStats({ kyoumi: 38520 }, ["kyoumi"]);
    expect(tracked(html)).toContain("10h 42m");
  });

  it("keeps the minutes, so 8.7 hours is not 8", () => {
    const html = flow(card(project({ hackatimeHours: 8.7 })));
    expect(tracked(card(project({ hackatimeHours: 8.7 })))).toContain("8h 42m");
    expect(html).toContain("8h 42m");
    expect(html).not.toMatch(/>8</);
  });

  it("says what the figure is, so it cannot be read as the approved one", () => {
    expect(tracked(card(project({ hackatimeHours: 10.7 })))).toContain(
      "tracked on Hackatime",
    );
  });

  it("drops a minutes remainder of zero rather than writing a bare 0", () => {
    expect(tracked(card(project({ hackatimeHours: 8 })))).toContain(">8h<");
    expect(tracked(card(project({ hackatimeHours: 1.4 })))).toContain(">1h 24m<");
  });

  it("carries a rounded-up 60 minutes into the hour instead of printing 9h 60m", () => {
    expect(tracked(card(project({ hackatimeHours: 9.999 })))).toContain(">10h<");
    expect(tracked(card(project({ hackatimeHours: 8.99 })))).toContain(">8h 59m<");
  });

  it("renders nothing when the hours are unknown", () => {
    for (const hours of [null, 0, -2, Number.NaN]) {
      const html = card(project({ hackatimeHours: hours }));
      expect(tracked(html)).toBeUndefined();
      expect(html).not.toContain("0h");
      expect(html).not.toContain("tracked on Hackatime");
    }
  });

  it("reads in minutes for a maker under an hour", () => {
    expect(tracked(card(project({ hackatimeHours: 0.5 })))).toContain(">30m<");
  });
});

describe("the submit receipt", () => {
  it("is not in the envelope's model", () => {
    const notices = collectNotices(project({ submissionStatus: "SUBMITTED" }));
    expect(notices.map((n) => n.key)).not.toContain("cut-ok");
  });

  it("is spoken by the card's live region, which is empty on mount", () => {
    const html = card(project());
    expect(html).toMatch(/<p class="sr-only" role="status"><\/p>/);
    expect(html).not.toContain("boarding-submitted");
  });

  it("prints in the submit dialog, at the size the action was taken at", () => {
    const html = renderToStaticMarkup(<SubmitReceipt ok="Submitted. Ari is now reviewing your project." />);
    expect(html).toContain("boarding-submitted");
    expect(html).toContain("Submitted");
    expect(html).toContain("Ari is now reviewing your project.");
  });
});

export type _NoticeProject = NoticeProject;

describe("the tear-off stub carries the send failure", () => {
  it("keeps the stub attached when the project was never sent", () => {
    const html = card(project({ submissionStatus: "SUBMITTED", ariSendError: "Ari 404" }));
    expect(html).toContain("boarding-stub");
    expect(html).toContain('data-tone="unsent"');
    expect(html).toContain("Not sent");
    expect(html).not.toContain("Cut to submit");
  });

  it("still offers the cut on a project that has not been submitted", () => {
    const html = card(project({ submissionStatus: "DRAFT" }));
    expect(html).toContain("Cut to submit");
    expect(html).not.toContain('data-tone="unsent"');
  });

  it("locks the seam so a sent project cannot be re-cut", () => {
    const html = card(project({ submissionStatus: "SUBMITTED", ariSendError: "x" }));
    expect(html).toContain("data-locked");
    expect(html).not.toContain("Cut to submit");
  });

  it("leaves a clean submitted project with no stub at all", () => {
    const html = card(project({ submissionStatus: "SUBMITTED" }));
    expect(html).not.toContain("boarding-stub");
    expect(html).not.toContain("Not sent");
  });
});
