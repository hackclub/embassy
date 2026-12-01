"use client";

import { useActionState, useState } from "react";
import { FlagIcon, RefreshCwIcon, SendIcon } from "lucide-react";
import {
  flagProjectAction,
  recheckDoubleDipAction,
  sendProjectAsTeamAction,
  unflagProjectAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import { submissionStatusLabel } from "@/lib/services/admin-attention";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SubmissionForms, { type SubmissionSummary } from "./SubmissionForms";

export type MemberSubmission = SubmissionSummary & { memberName: string };

export default function ProjectDetailForms({
  projectId,
  projectTitle,
  flaggedAt,
  flaggedReason,
  doubleDipYsws,
  doubleDipMatchedOn,
  doubleDipCheckedAt,
  memberSubmissions,
}: {
  projectId: string;
  projectTitle: string;
  flaggedAt: string | null;
  flaggedReason: string | null;
  doubleDipYsws: string | null;
  doubleDipMatchedOn: string | null;
  doubleDipCheckedAt: string | null;
  memberSubmissions: MemberSubmission[];
}) {
  const [flagState, flagAction, flagging] = useActionState<
    AdminFormState,
    FormData
  >(flagProjectAction, undefined);
  const [unflagState, unflagAction, unflagging] = useActionState<
    AdminFormState,
    FormData
  >(unflagProjectAction, undefined);
  const [dipState, dipAction, checkingDip] = useActionState<
    AdminFormState,
    FormData
  >(recheckDoubleDipAction, undefined);
  const [teamState, teamAction, sendingTeam] = useActionState<
    AdminFormState,
    FormData
  >(sendProjectAsTeamAction, undefined);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    memberSubmissions.find((entry) => entry.id === selectedId) ??
    memberSubmissions[0] ??
    null;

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

      {memberSubmissions.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle>Team submissions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Each team member has their own submission. Members who shipped
              together share one Ari review, so a status change, fraud review
              or send-back on one applies to everyone on that ship. Pick a
              member to reach a submission that was shipped separately.
            </p>
            <SelectField
              name="submissionMember"
              aria-label="Member whose submission to act on"
              defaultValue={selected?.id}
              onChange={setSelectedId}
              options={memberSubmissions.map((entry) => ({
                value: entry.id,
                label: `${entry.memberName} (${submissionStatusLabel(entry.status)})`,
              }))}
            />
            <p className="border-t border-govuk-border pt-3 text-sm text-muted-foreground">
              If members shipped separately, join every submission that is
              awaiting review into one ship led by the owner. Their separate
              Ari reviews are withdrawn and the team is sent to Ari once, so it
              is approved or rejected together. Awards no credits.
            </p>
            <form action={teamAction}>
              <input type="hidden" name="projectId" value={projectId} />
              <Button type="submit" variant="outline" disabled={sendingTeam}>
                <SendIcon className={sendingTeam ? "animate-pulse" : undefined} />
                {sendingTeam ? "Sending…" : "Send to Ari as one team"}
              </Button>
            </form>
            <FormAlerts error={teamState?.error} ok={teamState?.ok} />
          </CardContent>
        </Card>
      )}

      <SubmissionForms
        key={selected?.id ?? "none"}
        projectTitle={projectTitle}
        latestSubmission={selected}
      />
    </>
  );
}