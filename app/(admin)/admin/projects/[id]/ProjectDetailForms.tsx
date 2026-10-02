"use client";

import { useActionState } from "react";
import { FlagIcon, RefreshCwIcon } from "lucide-react";
import {
  flagProjectAction,
  recheckDoubleDipAction,
  setSubmissionStatusAction,
  unflagProjectAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Flag toggle, double-dip re-check, and status override for one project.
 *
 * The override never awards credits (Ari's job) and refuses to move an
 * already-awarded submission.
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
  latestSubmission: { id: string; status: string } | null;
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
                    <option value="DRAFT">DRAFT</option>
                    <option value="SUBMITTED">SUBMITTED</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="ACCEPTED">ACCEPTED</option>
                  </select>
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
    </>
  );
}