"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { retryAriSendAction } from "@/app/actions/submissions";
import {
  noticeSummary,
  noticeTotal,
  type Notice,
  type ProjectNotices,
} from "./noticeModel";

import "./message-envelope.css";

function InboxIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      focusable="false"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M3.75 4.5h16.5a.75.75 0 0 1 .75.75v9.75a.75.75 0 0 1-.75.75H15l-2.25 3-2.25-3H3.75a.75.75 0 0 1-.75-.75V5.25a.75.75 0 0 1 .75-.75Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path
        d="M3.4 11.25h4.05a.75.75 0 0 1 .7.48l.6 1.5a.75.75 0 0 0 .7.47h5.1a.75.75 0 0 0 .7-.47l.6-1.5a.75.75 0 0 1 .7-.48h4.05"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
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
                      {notice.creditsSettled && (
                        <p>
                          Your credits are yours either way. This doesn&apos;t
                          affect what you were paid. We&apos;ve got it flagged to
                          sort out. If it doesn&apos;t clear in a few days, ask us.
                        </p>
                      )}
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
        <Button
          aria-label={noticeSummary(groups)}
          aria-haspopup="dialog"
          className="focus-visible:shadow-[0_0_0_2px_var(--govuk-black)] focus-visible:[--tw-ring-shadow:none] focus-visible:outline-[length:3px] focus-visible:outline-[color:var(--govuk-focus)] focus-visible:outline-offset-2 focus-visible:outline-solid motion-reduce:transition-none"
          nativeButton
          onClick={() => setOpen(true)}
          render={<button />}
          size="touch"
          type="button"
          variant="outline"
        >
          <InboxIcon />
          <span>Inbox</span>
          <span
            aria-hidden="true"
            className="inline-flex min-w-5 items-center justify-center rounded-full bg-govuk-black px-1.5 text-[11px] font-bold text-govuk-white"
          >
            {total}
          </span>
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-govuk-black">
              Inbox
            </DialogTitle>
            <DialogDescription className="text-sm text-govuk-text-muted">
              {total} {total === 1 ? "message" : "messages"} on your projects.
            </DialogDescription>
          </DialogHeader>
          <MessageList
            groups={groups}
            retrying={retrying}
            retryResult={retryResult}
            onRetry={(projectId) => void retry(projectId)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
