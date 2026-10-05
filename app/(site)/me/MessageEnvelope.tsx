"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import TicketDialog from "./TicketDialog";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { retryAriSendAction } from "@/app/actions/submissions";
import {
  noticeSummary,
  noticeTotal,
  type Notice,
  type ProjectNotices,
} from "./noticeModel";

import "./message-envelope.css";

/**
 * The envelope in the top-right of `/me`: one button, one sheet, every message
 * on every ticket.
 *
 * It used to be one button per card, in each card's corner. That put the count
 * where the maker could see it but made it something to sweep for, and it grew
 * the corner row of every flagged card to fit a 44px target. One button at the
 * top of the page, listing everything, is the same information with one place to
 * look and nothing added to any card.
 *
 * The maker's actual complaint this answers is CONTEXT.md R11's: they cannot
 * tell which ticket a message belongs to. So every entry here is filed under
 * its project's title, in words, and the button's accessible name enumerates
 * the messages *and* names the project each belongs to — "3 messages: Kyoumi —
 * Not sent for review, …" — because a bare count tells a screen-reader user
 * that a control exists and nothing about what is behind it.
 *
 * Transient, action-derived results are deliberately not in the envelope. A
 * submit receipt belongs beside the submit; see `Notice` in ./noticeModel for
 * the split. What *is* transient here is the retry, because the retry button
 * now lives in this sheet, so its pending and failure states live here too and
 * are announced by the `role="status"` region below — empty on mount, filled
 * after an action resolves.
 */

/**
 * The icon the owner specified. `viewBox` kept at 0 0 24 24, and rendered at
 * 26px rather than the 80×80 it ships with — 80 is a poster, not a control.
 * 26px is the smallest of the 26–32 range that still reads as an envelope at a
 * glance on a phone, and it is what lets the stamp frame stay at 30px inside the
 * 44px target.
 *
 * The second path's `opacity="0.4"` is what gives it depth — it is the folded
 * flap behind the front of the envelope — so it stays. The two `fill`s are the
 * icon's own ink rather than `currentColor`, so tone is carried by the frame
 * around it and the count, not by recolouring the drawing.
 */
function Envelope() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      focusable="false"
      aria-hidden="true"
    >
      <path
        d="M3.73586 4.5C2.7772 4.5 2.00008 5.27724 2.00025 6.2359L2.00024 6.26829C2.01058 6.81904 2.28193 7.33272 2.73193 7.65165L2.7428 7.65929L10.713 13.2171C11.3896 13.689 12.2608 13.7479 12.9861 13.3941C13.0897 13.3435 13.1903 13.2845 13.287 13.2171L21.2569 7.65949C21.7224 7.33485 21.9998 6.8031 21.9998 6.23554C21.9996 5.27702 21.2229 4.5 20.2644 4.5H3.73586Z"
        fill="#343C54"
      />
      <path
        opacity="0.4"
        d="M22.0001 8.96973L14.145 14.4473C12.8562 15.346 11.1438 15.346 9.85507 14.4473L2.00023 8.96991L2 17.2498C2 18.4924 3.00736 19.4998 4.25 19.4998H19.75C20.9926 19.4998 22 18.4924 22 17.2498L22.0001 8.96973Z"
        fill="#343C54"
      />
    </svg>
  );
}

/**
 * The result of one retry attempt.
 *
 * `error` is set only when the retry failed, and is shown inside the fault that
 * caused it. `ok` is set only when it worked, in which case the fault is gone
 * from the server's copy of the data and this receipt stands in for it.
 */
type RetryResult = {
  projectId: string;
  projectTitle: string;
  error: string | null;
  ok: string | null;
};

/**
 * The sheet's contents: one section per project, its title in words, its
 * messages under it.
 *
 * Exported so the test can render the sheet without a click or a DOM. The sheet
 * only exists behind a press, and the two things a screenshot cannot show are
 * that the reviewer's note is real text in ordinary flow and that every message
 * is filed under a project title — so they need a route that is not a browser.
 */
export function MessageList({
  groups,
  retrying,
  retryResult,
  onRetry,
}: {
  groups: ProjectNotices[];
  /** The project whose retry is in flight, or null. */
  retrying: string | null;
  retryResult: RetryResult | null;
  onRetry: (projectId: string) => void;
}) {
  if (groups.length === 0) {
    // Reachable after all: a retry that succeeds clears the only fault that
    // opened the sheet. It says so plainly rather than rendering an empty box or
    // yanking the sheet out from under a maker who is still reading it.
    return (
      <p className="boarding-notif-clear">
        Nothing waiting on your tickets any more.
      </p>
    );
  }
  return (
    <div className="me-envelope-groups">
      {groups.map((group) => (
        <section
          key={group.id}
          className="me-envelope-group"
          aria-label={`Messages for ${group.title}`}
        >
          {/* The project title in words, above its messages. This is the whole
              reason the envelope is a list of groups and not a flat list: a maker
              who cannot tell which ticket a message belongs to ends up DMing the
              orgs (R11), and "which one" is answered by a heading, not by an
              ordering somebody has to remember. */}
          <h3 className="me-envelope-project">{group.title}</h3>
          <ul className="boarding-notifs" role="list">
            {group.notices.map((notice) => (
              <li key={notice.key} className="boarding-notif" data-tone={notice.tone}>
                <p className="boarding-notif-head">{notice.head}</p>
                <div className="boarding-notif-body">
                  {notice.key === "retry-ok" ? (
                    <p>{notice.body}</p>
                  ) : notice.key === "unified" ? (
                    <>
                      <p>{notice.error}</p>
                      <p>
                        Your credits are yours either way — this doesn&apos;t
                        affect what you were paid. We&apos;ve got it flagged to
                        sort out. If it doesn&apos;t clear in a few days, ask us.
                      </p>
                    </>
                  ) : notice.key === "review" ? (
                    <div className="boarding-review">
                      {notice.note && (
                        <div className="boarding-review-note">{notice.note}</div>
                      )}
                      <p className="boarding-review-next">{notice.nextStep}</p>
                    </div>
                  ) : (
                    <p>{notice.error}</p>
                  )}
                  {notice.key === "ari-send" &&
                    retryResult?.projectId === group.id &&
                    retryResult.error !== null && (
                      // A refusal that only arrives once the maker presses Retry.
                      // After the fault it belongs to, set apart so the newest line
                      // reads as the new one — and it is spoken by the page's
                      // role="status" region, which is empty on mount, so this copy
                      // is the visible half of one announcement rather than a
                      // second one.
                      <span className="boarding-notif-fresh">{retryResult.error}</span>
                    )}
                </div>
                {/* The retry travels with the fault it retries, and it names its
                    project: this sheet lists messages for every ticket at once,
                    so a button that only said "Retry sending to Ari" would not
                    say which one it is about. */}
                {notice.key === "ari-send" && (
                  <button
                    type="button"
                    className="boarding-notif-action"
                    onClick={() => onRetry(group.id)}
                    disabled={retrying === group.id}
                  >
                    {retrying === group.id
                      ? `Sending ${group.title} to Ari…`
                      : `Retry sending ${group.title} to Ari`}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function MessageEnvelope({ groups }: { groups: ProjectNotices[] }) {
  const [open, setOpen] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [retryResult, setRetryResult] = useState<RetryResult | null>(null);
  useBodyScrollLock(open);

  // A retry that succeeds clears `ariSendError` on the server, which takes the
  // notice that opened this sheet away with it. The maker pressed a button and
  // would otherwise be left with a sheet that emptied itself mid-read, so the
  // receipt stands in for the fault until they close it. This is the same
  // empty-state problem `.boarding-notif-clear` was written for, one level up.
  const shown = useMemo<ProjectNotices[]>(() => {
    // A failed retry leaves the list alone: its text is printed inside the fault
    // that caused it, so the newest line reads as the newest line.
    if (!retryResult || retryResult.error !== null) return groups;
    const receipt: Notice = {
      key: "retry-ok",
      tone: "info",
      head: "Sent to Ari",
      body: retryResult.ok ?? "Sent to Ari. Review is underway.",
    };
    const out = groups
      .map((g) =>
        g.id === retryResult.projectId
          ? {
              ...g,
              notices: g.notices.filter((n) => n.key !== "ari-send").concat(receipt),
            }
          : g,
      )
      .filter((g) => g.notices.length > 0);
    return out.some((g) => g.id === retryResult.projectId)
      ? out
      : [
          { id: retryResult.projectId, title: retryResult.projectTitle, notices: [receipt] },
          ...out,
        ];
  }, [groups, retryResult]);

  // Nothing waiting, no control. Not a disabled envelope: a maker with no
  // messages should not have a stamp in the corner to wonder about.
  if (groups.length === 0) return null;

  const total = noticeTotal(groups);
  const hasFault = groups.some((g) => g.notices.some((n) => n.tone === "alert"));

  async function retry(projectId: string): Promise<void> {
    const group = groups.find((g) => g.id === projectId);
    const title = group?.title ?? "your project";
    setRetrying(projectId);
    setRetryResult(null);
    try {
      const formData = new FormData();
      formData.set("projectId", projectId);
      const result = await retryAriSendAction(undefined, formData);
      setRetryResult(
        result?.error
          ? { projectId, projectTitle: title, error: result.error, ok: null }
          : { projectId, projectTitle: title, error: null, ok: result?.ok ?? null },
      );
    } catch {
      setRetryResult({
        projectId,
        projectTitle: title,
        error: "Couldn't reach the server. Try again in a moment.",
        ok: null,
      });
    } finally {
      setRetrying(null);
    }
  }

  // The one live region on the page for action results. Empty on first paint and
  // filled only once an action the maker took has resolved, which is the case
  // that does announce. The server-derived notices are deliberately *not* spoken
  // from here: they are already in this button's accessible name, which a
  // screen-reader user reaches by tab or rotor without anything interrupting
  // them, and a live region that already has content on load is silent anyway.
  const spoken = retryResult?.error ?? "";

  return (
    <>
      <p className="sr-only" role="status">
        {spoken}
      </p>
      <div className="me-envelope">
        <button
          type="button"
          className="me-envelope-btn"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-label={noticeSummary(groups)}
          data-tone={hasFault ? "alert" : "attention"}
        >
          <span className="me-envelope-stamp">
            <Envelope />
          </span>
          {/* The count, not just a dot: it is what tells a maker the corner is
              worth opening at all, and one from three is the difference between
              "something happened" and "several things need me". aria-hidden
              because the label above already says it. */}
          <span className="me-envelope-count" aria-hidden="true">
            {total}
          </span>
        </button>
      </div>

      {open &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={() => setOpen(false)}
            role="presentation"
          >
            <TicketDialog
              variant="project"
              title="Messages"
              label="Messages on your projects"
              onClose={() => setOpen(false)}
            >
              <MessageList
                groups={shown}
                retrying={retrying}
                retryResult={retryResult}
                onRetry={(projectId) => void retry(projectId)}
              />
            </TicketDialog>
          </div>,
          document.body,
        )}
    </>
  );
}