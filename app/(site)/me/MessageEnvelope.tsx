"use client";

import { useState } from "react";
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

type RetryResult = {
  projectId: string;
  projectTitle: string;
  error: string | null;
  ok: string | null;
};

export function withRetryReceipt(
  groups: ProjectNotices[],
  retryResult: RetryResult | null,
): ProjectNotices[] {
  if (!retryResult || retryResult.error !== null) return groups;
  const receipt: Notice = {
    key: "retry-ok",
    tone: "info",
    head: "Sent to Ari",
    body: retryResult.ok ?? "Sent to Ari. Review is underway.",
  };
  const next = groups.map((g) =>
    g.id === retryResult.projectId
      ? { ...g, notices: g.notices.filter((n) => n.key !== "ari-send").concat(receipt) }
      : g,
  );
  return next.some((g) => g.id === retryResult.projectId)
    ? next
    : [
        { id: retryResult.projectId, title: retryResult.projectTitle, notices: [receipt] },
        ...next,
      ];
}

export function MessageList({
  groups,
  retrying,
  retryResult,
  onRetry,
}: {
  groups: ProjectNotices[];
  retrying: string | null;
  retryResult: RetryResult | null;
  onRetry: (projectId: string) => void;
}) {
  const shown = withRetryReceipt(groups, retryResult);

  if (shown.length === 0) {
    return (
      <p className="boarding-notif-clear">
        Nothing waiting on your tickets any more.
      </p>
    );
  }
  return (
    <div className="me-envelope-groups">
      {shown.map((group) => (
        <section
          key={group.id}
          className="me-envelope-group"
          aria-label={`Messages for ${group.title}`}
        >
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
                      <span className="boarding-notif-fresh">{retryResult.error}</span>
                    )}
                </div>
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

  const hasMessages = groups.length > 0;

  if (!hasMessages && !open) return null;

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

  const pending = retrying ? groups.find((g) => g.id === retrying) : undefined;
  const spoken = pending
    ? `Sending ${pending.title} to Ari…`
    : (retryResult?.error ?? "");

  return (
    <>
      <p className="sr-only" role="status">
        {spoken}
      </p>
      {hasMessages && (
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
            <span className="me-envelope-count" aria-hidden="true">
              {total}
            </span>
          </button>
        </div>
      )}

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
                groups={groups}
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
