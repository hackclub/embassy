"use client";

// over 400 lines: the per-row admin controls share types and actions with the list; split when next touched.

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlagIcon, RefreshCwIcon } from "lucide-react";
import {
  flagProjectAction,
  markFraudReviewAction,
  recheckDoubleDipAction,
  unflagProjectAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import {
  ariSendAttention,
  submissionStatusLabel,
} from "@/lib/services/admin-attention";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import StatusBadge from "@/components/console/status-badge";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import ProjectsPager, { projectsHref } from "./ProjectsPager";

export type AdminProjectRow = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  hackatimeProjects: string[];
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  flaggedAt: string | null;
  flaggedReason: string | null;
  doubleDipYsws: string | null;
  doubleDipMatchedOn: string | null;
  doubleDipCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
  journalCount: number;
  submissionCount: number;
  user: {
    id: string;
    name: string;
    email: string | null;
    slackId: string | null;
    hasFlaggedProject: boolean;
  };
  submission: {
    id: string;
    status: string;
    ariPhase: string | null;
    ariDecision: string | null;
    forwarded: boolean;
    ariSendError: string | null;
    creditsAwarded: number | null;
    hackatimeHours: number | null;
    fraudVerdict: string | null;
    fraudTrustScore: number | null;
    createdAt: string;
  } | null;
};

const STATUS_ALL = "__all__";

function submissionVariant(status: string) {
  switch (status) {
    case "ACCEPTED":
      return "delivered" as const;
    case "REJECTED":
      return "cancelled" as const;
    case "FRAUD_REVIEW":
      return "awaiting" as const;
    case "SUBMITTED":
      return "in-progress" as const;
    default:
      return "pending" as const;
  }
}

function FlagControls({ project }: { project: AdminProjectRow }) {
  const [flagState, flagAction, flagging] = useActionState<
    AdminFormState,
    FormData
  >(flagProjectAction, undefined);
  const [unflagState, unflagAction, unflagging] = useActionState<
    AdminFormState,
    FormData
  >(unflagProjectAction, undefined);
  const [reason, setReason] = useState(project.flaggedReason ?? "");

  return (
    <div className="space-y-2">
      {project.flaggedAt ? (
        <form action={unflagAction} className="flex items-center gap-2">
          <input type="hidden" name="id" value={project.id} />
          <Button type="submit" variant="outline" size="sm" disabled={unflagging}>
            {unflagging ? "Clearing…" : "Clear flag"}
          </Button>
          <span className="text-xs text-muted-foreground">
            Flagged{" "}
            {new Date(project.flaggedAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </span>
        </form>
      ) : (
        <form action={flagAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={project.id} />
          <div className="min-w-40 flex-1">
            <Input
              name="reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (optional)"
              aria-label={`Flag reason for ${project.title}`}
              className="h-8 text-sm"
            />
          </div>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={flagging}
          >
            <FlagIcon />
            {flagging ? "Flagging…" : "Flag"}
          </Button>
        </form>
      )}
      {(flagState?.error || flagState?.ok || unflagState?.error || unflagState?.ok) && (
        <FormAlerts
          error={flagState?.error ?? unflagState?.error}
          ok={flagState?.ok ?? unflagState?.ok}
        />
      )}
    </div>
  );
}

function DoubleDipCell({ project }: { project: AdminProjectRow }) {
  const [state, formAction, pending] = useActionState<
    AdminFormState,
    FormData
  >(recheckDoubleDipAction, undefined);

  return (
    <div className="space-y-1">
      {project.doubleDipYsws ? (
        <StatusBadge
          variant="error"
          label={`Matches ${project.doubleDipYsws}`}
        />
      ) : project.doubleDipCheckedAt ? (
        <StatusBadge variant="active" label="No match" />
      ) : (
        <StatusBadge variant="pending" label="Not checked" />
      )}
      <form action={formAction}>
        <input type="hidden" name="id" value={project.id} />
        <Button
          type="submit"
          variant="ghost"
          size="sm"
          disabled={pending}
          className="h-7 px-2 text-xs"
        >
          <RefreshCwIcon className={pending ? "animate-spin" : undefined} />
          {pending ? "Checking…" : "Re-check"}
        </Button>
      </form>
      {state?.ok && <p className="text-xs text-muted-foreground">{state.ok}</p>}
      {state?.error && (
        <p className="text-xs text-destructive">{state.error}</p>
      )}
    </div>
  );
}

function SubmissionSummary({
  submission,
}: {
  submission: NonNullable<AdminProjectRow["submission"]>;
}) {
  const ariError = ariSendAttention(submission.ariSendError);
  return (
    <>
      <StatusBadge
        variant={submissionVariant(submission.status)}
        label={submissionStatusLabel(submission.status)}
      />
      <p className="text-xs text-muted-foreground">
        {submission.forwarded
          ? `Ari · ${submission.ariPhase ?? "queued"}`
          : "Not forwarded"}
        {submission.hackatimeHours !== null && ` · ${submission.hackatimeHours}h`}
      </p>
      {ariError && (
        <p role="alert" className="max-w-xs text-right text-xs text-destructive">
          {ariError.label}: {ariError.detail}
        </p>
      )}
      {submission.fraudVerdict === "failed" && (
        <p role="alert" className="max-w-xs text-right text-xs text-destructive">
          <strong className="font-medium">Fraud check failed</strong>{" "}
          {submission.fraudTrustScore === null
            ? "with no trust score reported."
            : `(trust ${submission.fraudTrustScore}).`}{" "}
          Open the project for the per-identity breakdown.
        </p>
      )}
    </>
  );
}

function FraudReviewButton({ submissionId }: { submissionId: string }) {
  const [state, action, pending] = useActionState<AdminFormState, FormData>(
    markFraudReviewAction,
    undefined,
  );

  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="submissionId" value={submissionId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Moving…" : "Move to fraud review"}
      </Button>
      {(state?.error || state?.ok) && (
        <p
          className={
            state.error
              ? "max-w-xs text-right text-xs text-destructive"
              : "max-w-xs text-right text-xs text-muted-foreground"
          }
        >
          {state.error ?? state.ok}
        </p>
      )}
    </form>
  );
}

export default function AdminProjectsClient({
  projects,
  initialFlaggedOnly,
  initialQuery,
  pageNumber,
  pageSize,
  totalCount,
}: {
  projects: AdminProjectRow[];
  initialFlaggedOnly: boolean;
  initialQuery: string;
  pageNumber: number;
  pageSize: number;
  totalCount: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initialQuery);
  const [flaggedOnly, setFlaggedOnly] = useState(initialFlaggedOnly);
  const [flaggedUserOnly, setFlaggedUserOnly] = useState(false);
  const [status, setStatus] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (flaggedOnly && !p.flaggedAt) return false;
      if (flaggedUserOnly && !p.user.hasFlaggedProject) return false;
      if (status && (p.submission?.status ?? "") !== status) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.user.name.toLowerCase().includes(q) ||
        (p.user.email ?? "").toLowerCase().includes(q) ||
        p.hackatimeProjects.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [projects, search, flaggedOnly, flaggedUserOnly, status]);

  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <form
            className="min-w-56 flex-1"
            onSubmit={(event) => {
              event.preventDefault();
              router.push(projectsHref({ flaggedOnly, query: search.trim(), pageNumber: 1 }));
            }}
          >
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, maker or Hackatime project (enter searches all)…"
              aria-label="Search projects"
            />
          </form>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={flaggedOnly}
              onChange={(event) => {
                setFlaggedOnly(event.target.checked);
                router.replace(
                  projectsHref({
                    flaggedOnly: event.target.checked,
                    query: initialQuery,
                    pageNumber: 1,
                  }),
                );
              }}
              className="size-4 accent-govuk-black"
            />
            Flagged only
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={flaggedUserOnly}
              onChange={(e) => setFlaggedUserOnly(e.target.checked)}
              className="size-4 accent-govuk-black"
            />
            Maker has a flagged project
          </label>
          <SelectField
            name="submissionStatus"
            aria-label="Filter by submission status"
            className="w-40"
            options={[
              { value: STATUS_ALL, label: "Any status" },
              { value: "SUBMITTED", label: "Submitted" },
              { value: "FRAUD_REVIEW", label: "Fraud review" },
              { value: "ACCEPTED", label: "Accepted" },
              { value: "REJECTED", label: "Rejected" },
            ]}
            defaultValue={STATUS_ALL}
            onChange={(next) => setStatus(next === STATUS_ALL ? "" : next)}
          />
        </div>

        <p className="text-sm text-muted-foreground">
          {filtered.length} of {totalCount} shown
          {totalCount > projects.length &&
            ` · ${(pageNumber - 1) * pageSize + 1}–${(pageNumber - 1) * pageSize + projects.length} loaded`}
        </p>

        <ProjectsPager
          flaggedOnly={flaggedOnly}
          query={initialQuery}
          pageNumber={pageNumber}
          pageSize={pageSize}
          totalCount={totalCount}
        />

        <ul className="grid gap-3" role="list">
          {filtered.map((p) => (
            <li
              key={p.id}
              className={cn(
                "rounded-lg border p-4",
                p.flaggedAt
                  ? "border-destructive/40 bg-destructive/5"
                  : "border-govuk-border",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.flaggedAt && (
                      <StatusBadge variant="error" label="Flagged" />
                    )}
                    {p.doubleDipYsws && (
                      <StatusBadge
                        variant="error"
                        label={`Double-dip · ${p.doubleDipYsws}`}
                      />
                    )}
                    <h3 className="font-semibold">
                      <Link
                        href={`/admin/projects/${p.id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {p.title}
                      </Link>
                    </h3>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {p.user.name}
                    {p.user.email ? ` · ${p.user.email}` : ""}
                    {p.user.hasFlaggedProject && !p.flaggedAt
                      ? " · has another flagged project"
                      : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {p.hackatimeProjects.length > 0
                      ? p.hackatimeProjects.join(", ")
                      : "No Hackatime projects linked"}
                    {" · "}
                    {p.journalCount} journal{p.journalCount === 1 ? "" : "s"}
                    {" · "}
                    {p.submissionCount} submission
                    {p.submissionCount === 1 ? "" : "s"}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-2">
                  {p.submission ? (
                    <SubmissionSummary submission={p.submission} />
                  ) : (
                    <StatusBadge variant="pending" label="Never submitted" />
                  )}
                  <Button render={<Link href={`/admin/projects/${p.id}`} />} size="sm" variant="outline">
                    Details
                  </Button>
                  {p.submission?.status === "SUBMITTED" && (
                    <FraudReviewButton submissionId={p.submission.id} />
                  )}
                </div>
              </div>

              <div className="mt-3 grid gap-3 border-t border-govuk-border pt-3 md:grid-cols-2">
                <FlagControls project={p} />
                <DoubleDipCell project={p} />
              </div>

              {p.flaggedReason && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Reason: {p.flaggedReason}
                </p>
              )}
            </li>
          ))}
        </ul>

        {filtered.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No projects match these filters.
          </p>
        )}

        <ProjectsPager
          flaggedOnly={flaggedOnly}
          query={initialQuery}
          pageNumber={pageNumber}
          pageSize={pageSize}
          totalCount={totalCount}
        />
      </CardContent>
    </Card>
  );
}