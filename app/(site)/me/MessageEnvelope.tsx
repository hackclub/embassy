"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import TicketDialog from "./TicketDialog";
import { useBodyScrollLock } from "./useBodyScrollLock";
import { requestProjectEdit } from "./editIntent";
import { retryAriSendAction } from "@/app/actions/submissions";
import {
  noticeSummary,
  noticeTotal,
  type Notice,
  type ProjectNotices,
} from "./noticeModel";

import "./inbox.css";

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
    label: "Sent for review",
    summary: retryResult.ok ?? "It is with the reviewers now.",
  };
  const next = groups.map((g) =>
    g.id === retryResult.projectId
      ? {
          ...g,
          notices: g.notices
            .filter((n) => n.key !== "ari-send")
            .concat(receipt),
        }
      : g,
  );
  return next.some((g) => g.id === retryResult.projectId)
    ? next
    : [
        {
          id: retryResult.projectId,
          title: retryResult.projectTitle,
          notices: [receipt],
        },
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
    return <p className="mi-empty">You have no messages.</p>;
  }

  return (
    <div className="mi-list">
      {shown.map((group) =>
        group.notices.map((notice) => (
          <article
            key={group.id + notice.key}
            className="mi-row"
            data-tone={notice.tone}
          >
            <p className="mi-project">{group.title}</p>
            <h3 className="mi-label">{notice.label}</h3>
            <p className="mi-summary">{notice.summary}</p>

            {notice.key === "review" && notice.detail !== null && (
              <p className="mi-feedback">{notice.detail}</p>
            )}
            {notice.key !== "review" && "detail" in notice && notice.detail && (
              <p className="mi-detail">{notice.detail}</p>
            )}
            {notice.key === "ari-send" &&
              retryResult?.projectId === group.id &&
              retryResult.error !== null && (
                <p className="mi-detail">{retryResult.error}</p>
              )}

            {notice.key === "unified" && notice.creditsSettled && (
              <p className="mi-detail">
                Your credits are yours. This does not affect what you were paid.
              </p>
            )}

            {"nextStep" in notice && (
              <p className="mi-next">{notice.nextStep}</p>
            )}

            <div className="mi-actions">
              {"action" in notice && notice.action === "edit" ? (
                <Button
                  type="button"
                  nativeButton
                  render={<button />}
                  variant="default"
                  size="touch"
                  className="mi-button"
                  onClick={() => {
                    requestProjectEdit(group.id);
                    onRetry(group.id);
                  }}
                >
                  Edit your project
                </Button>
              ) : (
                <p className="mi-noaction">You do not need to do anything.</p>
              )}

              {notice.key === "ari-send" && (
                <Button
                  type="button"
                  nativeButton
                  render={<button />}
                  variant="outline"
                  size="touch"
                  className="mi-button"
                  onClick={() => onRetry(group.id)}
                  disabled={retrying === group.id}
                >
                  {retrying === group.id
                    ? `Sending ${group.title}`
                    : `Try sending ${group.title} again`}
                </Button>
              )}
            </div>
          </article>
        )),
      )}
    </div>
  );
}

export default function MessageEnvelope({
  groups,
}: {
  groups: ProjectNotices[];
}) {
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
          : {
              projectId,
              projectTitle: title,
              error: null,
              ok: result?.ok ?? null,
            },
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
          className="rounded-none bg-govuk-green text-govuk-white hover:bg-govuk-green-dark focus-visible:shadow-[0_0_0_2px_var(--govuk-black)] focus-visible:[--tw-ring-shadow:none] focus-visible:outline-[length:3px] focus-visible:outline-[color:var(--govuk-focus)] focus-visible:outline-offset-2 focus-visible:outline-solid motion-reduce:transition-none"
          nativeButton
          onClick={() => setOpen(true)}
          render={<button />}
          size="lg"
          type="button"
          variant="default"
        >
          Inbox
        </Button>
      )}

      {open &&
        createPortal(
          <div
            className="game-popup-backdrop"
            onClick={() => setOpen(false)}
            role="presentation"
          >
            <TicketDialog
              variant="paper"
              title="Inbox"
              label="Inbox"
              onClose={() => setOpen(false)}
            >
              <p className="mb-4 text-sm text-govuk-text-muted">
                {total} {total === 1 ? "message" : "messages"} on your projects.
              </p>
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
