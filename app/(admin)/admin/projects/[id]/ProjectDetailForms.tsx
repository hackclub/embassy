"use client";

import { useActionState } from "react";
import { FlagIcon, RefreshCwIcon, SendIcon } from "lucide-react";
import {
  flagProjectAction,
  pushToUnifiedAction,
  recheckDoubleDipAction,
  retryAriSendAction,
  setSubmissionStatusAction,
  unflagProjectAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import { ADMIN_SETTABLE_STATUSES, ariSendAttention, unifiedAttention } from "@/lib/services/admin-attention";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * What the status/forward controls need about the latest submission. No maker
 * PII crosses this boundary — ids and pipeline state only.
 */
type SubmissionSummary = {
  id: string;
  status: string;
  ariSendError?: string | null;
  unifiedAirtableRecordId?: string | null;
  unifiedSentAt?: string | null;
  unifiedError?: string | null;
};

/**
 * Flag toggle, double-dip re-check, status override, and the two retries that
 * used to need a shell on the box, for one project.
 *
 * The override never awards credits (Ari's job), refuses to move an
 * already-awarded submission, and requires a reason the maker can act on.
 */
export default function ProjectDetailForms({
  projectId,
  projectTitle,
  flaggedAt,
  flaggedReason,
  doubleDipYsws,
  doubleDipMatchedOn,
  doubleDipCheckedAt,
  latestSubmission,
}: {
  projectId: string;
  projectTitle: string;
  flaggedAt: string | null;
  flaggedReason: string | null;
  doubleDipYsws: string | null;
  doubleDipMatchedOn: string | null;
  doubleDipCheckedAt: string | null;
  latestSubmission: SubmissionSummary | null;
}) {
  const [flagState, flagAction, flagging] = useActionState<
    AdminFormState,
    FormData
  >(flagProjectAction, undefined);
  const [unflagState, unflagAction, unflagging] = useActionState<
    AdminFormState,
    FormData
  >(unflagProjectAction, undefined);
  const [statusState, statusAction, savingStatus] = useActionState<
    AdminFormState,
    FormData
  >(setSubmissionStatusAction, undefined);
  const [dipState, dipAction, checkingDip] = useActionState<
    AdminFormState,
    FormData
  >(recheckDoubleDipAction, undefined);
  const [ariState, ariAction, sendingAri] = useActionState<
    AdminFormState,
    FormData
  >(retryAriSendAction, undefined);
  const [unifiedState, unifiedAction, pushingUnified] = useActionState<
    AdminFormState,
    FormData
  >(pushToUnifiedAction, undefined);

  // Computed once rather than per-render-site: these are pure derivations of
  // props, and repeating them three times is how a neutral state accidentally
  // diverges from an error state.
  const ariError = ariSendAttention(latestSubmission?.ariSendError);
  const unified = unifiedAttention({
    unifiedAirtableRecordId: latestSubmission?.unifiedAirtableRecordId ?? null,
    unifiedSentAt: latestSubmission?.unifiedSentAt ?? null,
    unifiedError: latestSubmission?.unifiedError ?? null,
  });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Flag</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            A flagged project is held: its submission is not forwarded to Ari
            and stays undecided until you clear the flag. Anything already in
            Ari is withdrawn when you flag.
          </p>

          {flaggedAt ? (
            <>
              <p className="text-sm">
                Flagged{" "}
                {new Date(flaggedAt).toLocaleString("en-GB")}
                {flaggedReason ? ` — ${flaggedReason}` : ""}
              </p>
              <form action={unflagAction}>
                <input type="hidden" name="id" value={projectId} />
                <Button type="submit" variant="outline" disabled={unflagging}>
                  {unflagging ? "Clearing…" : "Clear flag"}
                </Button>
              </form>
              <FormAlerts error={unflagState?.error} ok={unflagState?.ok} />
            </>
          ) : (
            <form action={flagAction} className="space-y-2">
              <input type="hidden" name="id" value={projectId} />
              <div className="space-y-1.5">
                <Label htmlFor="flag-reason">Reason (optional)</Label>
                <Input
                  id="flag-reason"
                  name="reason"
                  placeholder="Why is this held?"
                  maxLength={500}
                />
              </div>
              <Button type="submit" variant="outline" disabled={flagging}>
                <FlagIcon />
                {flagging ? "Flagging…" : "Flag project"}
              </Button>
              <FormAlerts error={flagState?.error} ok={flagState?.ok} />
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Double-dip check</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Checks the public YSWS entries feed for an approved project sharing
            this repo or demo URL. Recorded for review only — it never blocks a
            submission.
          </p>
          {doubleDipYsws ? (
            <p className="text-sm font-medium">
              Matches an approved entry in{" "}
              <span className="text-destructive">{doubleDipYsws}</span> (
              {doubleDipMatchedOn}).
            </p>
          ) : doubleDipCheckedAt ? (
            <p className="text-sm text-muted-foreground">
              No match. Last checked{" "}
              {new Date(doubleDipCheckedAt).toLocaleString("en-GB")}.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Not checked yet.</p>
          )}
          <form action={dipAction}>
            <input type="hidden" name="id" value={projectId} />
            <Button type="submit" variant="outline" disabled={checkingDip}>
              <RefreshCwIcon className={checkingDip ? "animate-spin" : undefined} />
              {checkingDip ? "Checking…" : "Re-check now"}
            </Button>
          </form>
          <FormAlerts error={dipState?.error} ok={dipState?.ok} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Submission status</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {latestSubmission ? (
            <>
              <p className="text-sm text-muted-foreground">
                Latest submission is{" "}
                <span className="font-medium text-foreground">
                  {latestSubmission.status}
                </span>
                . Overrides do not award credits — that stays with Ari.
              </p>
              <form action={statusAction} className="space-y-2">
                <input type="hidden" name="submissionId" value={latestSubmission.id} />
                <div className="space-y-1.5">
                  <Label htmlFor="status-override">Set status</Label>
                  <select
                    id="status-override"
                    name="status"
                    defaultValue={latestSubmission.status}
                    className="h-9 w-full rounded-lg border bg-background px-3 text-sm"
                  >
                    {ADMIN_SETTABLE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                {/* ACCEPTED is not offered, and the server refuses it too. Ari
                    returns the approval; an admin cannot write one, because
                    credits are the payout. Offering it here would have made the
                    form and the action disagree. */}
                {/* Required, and it is the text the maker reads: R10 is that a
                    rejection nobody can act on is the most-cited YSWS failure,
                    so the reason is typed here rather than templated in the
                    action. */}
                <div className="space-y-1.5">
                  <Label htmlFor="status-reason">Reason the maker will see</Label>
                  <Textarea
                    id="status-reason"
                    name="reason"
                    required
                    minLength={10}
                    maxLength={500}
                    rows={3}
                    placeholder="What is wrong, and what would fix it? The maker reads this verbatim."
                  />
                  <p className="text-xs text-muted-foreground">
                    Required. Stored as the submission&apos;s review reason —
                    a rejection with no actionable reason is the failure mode
                    this exists to prevent.
                  </p>
                </div>
                <Button type="submit" disabled={savingStatus}>
                  {savingStatus ? "Saving…" : "Apply status"}
                </Button>
                <FormAlerts
                  error={statusState?.error}
                  ok={statusState?.ok}
                />
              </form>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              “{projectTitle}” has never been submitted.
            </p>
          )}
        </CardContent>
      </Card>

      {latestSubmission && (
        <Card>
          <CardHeader>
            <CardTitle>Forwarding</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* The retry target `flagProjectAction` and `unflagProjectAction`
                already told the admin to use: both messages end in "retry",
                and until this existed neither pointed at anything. */}
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Sends the latest submission to Ari if the original forward
                failed. A flagged project stays held — the hold is checked
                before anything is sent. Awards no credits.
              </p>
              {ariError ? (
                <p role="alert" className="text-destructive text-sm">
                  {ariError.label}: {ariError.detail}
                </p>
              ) : (
                <p className="text-muted-foreground text-sm">
                  No recorded send failure.
                </p>
              )}
              <form action={ariAction}>
                <input type="hidden" name="submissionId" value={latestSubmission.id} />
                <Button type="submit" variant="outline" disabled={sendingAri}>
                  <SendIcon className={sendingAri ? "animate-pulse" : undefined} />
                  {sendingAri ? "Sending…" : "Retry Ari forward"}
                </Button>
              </form>
              <FormAlerts error={ariState?.error} ok={ariState?.ok} />
            </div>

            <div className="space-y-2 border-t pt-4">
              {/* Neutral on purpose: most submissions are never meant to reach
                  Unified, so "not in Unified" is information, not a fault.
                  Only `unifiedError` is styled as an error. */}
              <p className="text-sm text-muted-foreground">
                Unified:{" "}
                <span
                  className={
                    unified.tone === "error"
                      ? "font-medium text-destructive"
                      : "font-medium text-foreground"
                  }
                >
                  {unified.label}
                </span>
              </p>
              {unified.detail && (
                <p
                  className={
                    unified.tone === "error"
                      ? "text-destructive text-xs"
                      : "text-muted-foreground text-xs"
                  }
                >
                  {unified.detail}
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                Re-runs the Unified handoff for this submission instead of{" "}
                <code>bun run push:unified</code> on the box. Only an accepted,
                Ari-approved final is forwarded, and a repeat push updates the
                existing record rather than creating a second one.
              </p>
              <form action={unifiedAction}>
                <input type="hidden" name="submissionId" value={latestSubmission.id} />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={pushingUnified}
                >
                  <RefreshCwIcon className={pushingUnified ? "animate-spin" : undefined} />
                  {pushingUnified ? "Pushing…" : "Push to Unified"}
                </Button>
              </form>
              <FormAlerts
                error={unifiedState?.error}
                ok={unifiedState?.ok}
              />
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}