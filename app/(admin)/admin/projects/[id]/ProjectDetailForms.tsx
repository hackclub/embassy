"use client";

import { useActionState } from "react";
import { FlagIcon, RefreshCwIcon, SendIcon } from "lucide-react";
import {
  flagProjectAction,
  markFraudReviewAction,
  pushToUnifiedAction,
  recheckDoubleDipAction,
  retryAriSendAction,
  revertSubmissionToAriAction,
  setSubmissionStatusAction,
  unflagProjectAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import {
  ADMIN_SETTABLE_STATUSES,
  ariSendAttention,
  submissionStatusLabel,
  unifiedAttention,
} from "@/lib/services/admin-attention";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type SubmissionSummary = {
  id: string;
  status: string;
  ariSendError?: string | null;
  unifiedAirtableRecordId?: string | null;
  unifiedSentAt?: string | null;
  unifiedError?: string | null;
};

function FraudReviewForm({ submissionId }: { submissionId: string }) {
  const [state, action, pending] = useActionState<AdminFormState, FormData>(
    markFraudReviewAction,
    undefined,
  );

  return (
    <div className="space-y-2 border-b border-govuk-border pb-3">
      <p className="text-sm text-muted-foreground">
        Ari does not send a webhook when it moves a ship into fraud review, so
        record it here. The maker gets the fraud review message, and Ari&apos;s
        approval still settles the submission to ACCEPTED.
      </p>
      <form action={action}>
        <input type="hidden" name="submissionId" value={submissionId} />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Moving…" : "Move to fraud review"}
        </Button>
      </form>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </div>
  );
}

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
  const [revertState, revertAction, reverting] = useActionState<
    AdminFormState,
    FormData
  >(revertSubmissionToAriAction, undefined);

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
                {flaggedReason ? ` (${flaggedReason})` : ""}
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
            this repo or demo URL. Recorded for reviewiew only , it never blocks a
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

      {latestSubmission && latestSubmission.status === "ACCEPTED" && (
        <Card>
          <CardHeader>
            <CardTitle>Send back for review</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This project was approved. If it should have gone through more of
              the review before being approved, send it back: it returns to
              SUBMITTED and is re-sent to Ari for a fresh review. You can
              reverse its credits and remove its wrong Unified/Airtable record
              in the same step. The maker gets a DM explaining why.
            </p>
            <form action={revertAction} className="space-y-2">
              <input
                type="hidden"
                name="submissionId"
                value={latestSubmission.id}
              />
              <div className="space-y-1.5">
                <Label htmlFor="revert-reason">Why the maker will see</Label>
                <Textarea
                  id="revert-reason"
                  name="reason"
                  required
                  minLength={10}
                  maxLength={500}
                  rows={3}
                  placeholder="What went wrong and why is it being reviewed again? Sent verbatim in the maker's DM."
                />
              </div>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  name="reverseCredits"
                  value="1"
                  defaultChecked
                  className="mt-0.5"
                />
                <span>
                  Reverse the awarded credits. Uncheck only if you already
                  removed them for this approval, so they are not taken twice.
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  name="removeUnified"
                  value="1"
                  defaultChecked
                  className="mt-0.5"
                />
                <span>
                  Remove the wrongly-created Unified/Airtable record for this
                  approval, if one exists.
                </span>
              </label>
              <Button
                type="submit"
                variant="destructive"
                disabled={reverting}
              >
                <RefreshCwIcon
                  className={reverting ? "animate-spin" : undefined}
                />
                {reverting ? "Sending back…" : "Send back to Ari review"}
              </Button>
              <FormAlerts error={revertState?.error} ok={revertState?.ok} />
            </form>
          </CardContent>
        </Card>
      )}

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
                  {submissionStatusLabel(latestSubmission.status)}
                </span>
                . Overrides do not award credits , that stays with Ari.
              </p>
              {latestSubmission.status === "SUBMITTED" && (
                <FraudReviewForm submissionId={latestSubmission.id} />
              )}
              <form action={statusAction} className="space-y-2">
                <input type="hidden" name="submissionId" value={latestSubmission.id} />
                <div className="space-y-1.5">
                  <Label>Set status</Label>
                  <SelectField
                    name="status"
                    aria-label="Set status"
                    options={ADMIN_SETTABLE_STATUSES.map((s) => ({
                      value: s,
                      label: s,
                    }))}
                    defaultValue={latestSubmission.status}
                  />
                </div>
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
                    Required. Stored as the submission&apos;s review reason ,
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
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Sends the latest submission to Ari if the original forward
                failed. A flagged project stays held , the hold is checked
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

            <div className="space-y-2 border-t border-govuk-border pt-4">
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