import { requireAdminPage } from "@/lib/guards";
import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import {
  deflationAttention,
  eligibilityAttention,
  submissionStatusLabel,
  unifiedAttention,
} from "@/lib/services/admin-attention";
import type { AriStoredFraudCheck } from "@/lib/ari-review-fields";
import PageHeader from "@/components/console/page-header";
import ProjectDetailForms from "./ProjectDetailForms";
import TeamCard from "./TeamCard";
import PermanentRejectionCard from "./PermanentRejectionCard";
import PinProjectButton from "../../home/PinProjectButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function fraudChecks(s: { ariFraudChecks: unknown }): AriStoredFraudCheck[] {
  const raw = s.ariFraudChecks;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((check) => {
    if (typeof check !== "object" || check === null) return [];
    const c = check as Record<string, unknown>;
    const slackId = typeof c.slack_id === "string" ? c.slack_id : null;
    const score =
      typeof c.trust_score === "number" && Number.isFinite(c.trust_score)
        ? c.trust_score
        : null;
    const text =
      typeof c.justification === "string" ? c.justification.trim() : "";
    return [
      { slack_id: slackId, trust_score: score, justification: text || null },
    ];
  });
}

function Detail({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-govuk-border py-2 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="max-w-md text-right text-sm font-medium break-words">
        {children}
      </dd>
    </div>
  );
}

function ExternalLink({ href, label }: { href: string | null; label: string }) {
  if (!href) return <span className="text-muted-foreground">Not set</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-4"
    >
      {label}
    </a>
  );
}

export default async function AdminProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireAdminPage();
  const canViewPII = hasPIIAccess(user.role);

  const { id } = await params;

  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          ...nameSelectFor(canViewPII),
          email: true,
          yswsEligible: true,
          hcaId: true,
          hackatimeUid: true,
          creditsBalance: true,
          createdAt: true,
          flaggedProjects: { select: { id: true, title: true } },
        },
      },
      journalEntries: {
        orderBy: { entryDate: "desc" },
        take: 10,
        select: {
          id: true,
          title: true,
          entryDate: true,
          capturedSeconds: true,
        },
      },
      submissions: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          userId: true,
          status: true,
          createdAt: true,
          reviewedAt: true,
          reviewReason: true,
          ariSubmissionId: true,
          ariPhase: true,
          ariDecision: true,
          ariSendError: true,
          thesisSentAt: true,
          thesisError: true,
          thesisRemovedAt: true,
          ariFraudVerdict: true,
          ariFraudTrustScore: true,
          ariFraudChecks: true,
          ariFraudCheckedAt: true,
          creditsAwarded: true,
          hackatimeHours: true,
          ariApprovedHours: true,
          hackatimeSourceUid: true,
          hackatimeSourceProjects: true,
          hackatimeSourceStartDate: true,
          unifiedAirtableRecordId: true,
          unifiedSentAt: true,
          unifiedError: true,
        },
      },
      members: {
        orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
        include: {
          user: {
            select: {
              id: true,
              ...nameSelectFor(canViewPII),
              email: true,
            },
          },
        },
      },
    },
  });
  if (!project) redirect("/admin/projects");

  const unexplainedDeflations = new Set<string>();
  {
    const rows = await prisma.auditLog.findMany({
      where: {
        entityType: "Submission",
        entityId: { in: project.submissions.map((s) => s.id) },
        action: "SUBMISSION_ACCEPTED",
      },
      select: { entityId: true, afterValue: true },
    });
    for (const row of rows) {
      const value = row.afterValue as { unexplainedDeflation?: unknown } | null;
      if (value?.unexplainedDeflation === true)
        unexplainedDeflations.add(row.entityId);
    }
  }

  const maker = project.user;
  const slackNames = await slackNamesFor([
    maker.slackId,
    ...project.members.map((m) => m.user.slackId)
  ]);
  const makerName = viewerName(maker, slackNames, canViewPII, "unknown maker");
  const memberName = new Map(
    project.members.map((m) => [
      m.userId,
      viewerName(m.user, slackNames, canViewPII, "unnamed member")
    ])
  );
  // submissions are newest first, so the first one seen per member is their latest
  const seenMembers = new Set<string>();
  const memberSubmissions = project.submissions.flatMap((submission) => {
    if (seenMembers.has(submission.userId)) return [];
    seenMembers.add(submission.userId);
    return [
      {
        id: submission.id,
        status: submission.status,
        ariSendError: submission.ariSendError,
        unifiedAirtableRecordId: submission.unifiedAirtableRecordId,
        unifiedSentAt: submission.unifiedSentAt?.toISOString() ?? null,
        unifiedError: submission.unifiedError,
        memberName: memberName.get(submission.userId) ?? "former member",
      },
    ];
  });
  const rosterMembers = project.members.map((m) => ({
    userId: m.userId,
    displayName: memberName.get(m.userId) ?? "unnamed member",
    email: m.user.email,
    role: m.role
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={project.title}
        description={`Project for ${makerName}`}
        backHref="/admin/projects"
        backLabel="All projects"
        actions={
          <PinProjectButton
            projectId={project.id}
            isPinned={project.pinnedAt !== null}
          />
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Project</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-4 text-sm whitespace-pre-wrap">
                {project.description ?? "No description."}
              </p>
              <dl>
                <Detail label="Code URL">
                  <ExternalLink
                    href={project.githubUrl}
                    label={project.githubUrl ?? "Not set"}
                  />
                </Detail>
                <Detail label="Demo URL">
                  <ExternalLink
                    href={project.demoUrl}
                    label={project.demoUrl ?? "Not set"}
                  />
                </Detail>
                <Detail label="Thumbnail">
                  {project.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={project.thumbnailUrl}
                      alt=""
                      className="max-h-32 rounded border-govuk-border"
                    />
                  ) : (
                    <span className="text-muted-foreground">Not set</span>
                  )}
                </Detail>
                <Detail label="Hackatime projects">
                  {project.hackatimeProjects.length > 0
                    ? project.hackatimeProjects.join(", ")
                    : "Not set"}
                </Detail>
                <Detail label="AI declaration">
                  {project.aiDeclaration ?? "Not set"}
                </Detail>
                <Detail label="Created">
                  {project.createdAt.toLocaleString("en-GB")}
                </Detail>
                <Detail label="Last updated">
                  {project.updatedAt.toLocaleString("en-GB")}
                </Detail>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Submissions ({project.submissions.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {project.submissions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Never submitted.
                </p>
              ) : (
                <ol className="divide-y" role="list">
                  {project.submissions.map((s) => (
                    <li key={s.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{submissionStatusLabel(s.status)}</span>
                        {s.userId && (
                          <span className="text-muted-foreground">
                            by {memberName.get(s.userId) ?? "unknown"}
                          </span>
                        )}
                        <span className="text-muted-foreground">
                          {s.createdAt.toLocaleString("en-GB")}
                        </span>
                        {s.ariSubmissionId && (
                          <span className="text-xs text-muted-foreground">
                            Ari: {s.ariPhase ?? "queued"}
                            {s.ariDecision ? ` · ${s.ariDecision}` : ""}
                          </span>
                        )}
                        {s.creditsAwarded !== null && (
                          <span className="text-xs font-medium">
                            +{s.creditsAwarded} credits
                          </span>
                        )}
                      </div>
                      {s.hackatimeHours !== null && (
                        <p className="text-muted-foreground">
                          {s.hackatimeHours}h from{" "}
                          {s.hackatimeSourceProjects.join(", ") || "Not set"}
                          {s.hackatimeSourceStartDate
                            ? ` (since ${s.hackatimeSourceStartDate})`
                            : ""}
                        </p>
                      )}
                      {(s.thesisSentAt || s.thesisError) && (
                        <p className="text-muted-foreground text-xs">
                          Thesis:{" "}
                          {s.thesisRemovedAt
                            ? "removed"
                            : s.thesisSentAt
                              ? "sent"
                              : `not sent (${s.thesisError})`}
                        </p>
                      )}
                      {s.ariSendError && (
                        <p className="text-destructive text-xs">
                          {s.ariSendError}
                        </p>
                      )}
                      {s.ariFraudVerdict === "failed" && (
                        <p className="text-destructive text-xs">
                          <strong className="font-medium">
                            Failed Ari&apos;s fraud check
                          </strong>{" "}
                          {s.ariFraudTrustScore === null
                            ? "with no trust score reported."
                            : `(lowest trust score ${s.ariFraudTrustScore}).`}{" "}
                          Credits were left alone on purpose, so this needs a
                          deliberate decision.
                        </p>
                      )}
                      {fraudChecks(s).length > 0 && (
                        <div className="mt-1 space-y-1">
                          {s.ariFraudCheckedAt && (
                            <p className="text-muted-foreground text-xs">
                              Checked{" "}
                              {new Date(s.ariFraudCheckedAt).toLocaleString()}.
                            </p>
                          )}
                          <ul role="list" className="space-y-1">
                            {fraudChecks(s).map((check, i) => (
                              <li key={i} className="text-xs">
                                <span className="font-medium">
                                  {check.slack_id ?? "unidentified identity"}
                                </span>
                                {check.trust_score !== null && (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · trust {check.trust_score}
                                  </span>
                                )}
                                {check.justification && (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · {check.justification}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {(() => {
                        const cut = deflationAttention({
                          ariApprovedHours: s.ariApprovedHours,
                          hackatimeHours: s.hackatimeHours,
                          unexplained: unexplainedDeflations.has(s.id),
                        });
                        if (!cut) return null;
                        return (
                          <p
                            className={
                              cut.tone === "error"
                                ? "text-destructive text-xs"
                                : "text-muted-foreground text-xs"
                            }
                          >
                            <strong className="font-medium">
                              {cut.label}.
                            </strong>{" "}
                            {cut.detail}
                          </p>
                        );
                      })()}
                      {(() => {
                        const eligible = eligibilityAttention(
                          project.user.yswsEligible,
                        );
                        if (!eligible) return null;
                        return (
                          <p
                            className={
                              eligible.tone === "error"
                                ? "text-destructive text-xs"
                                : "text-muted-foreground text-xs"
                            }
                          >
                            <strong className="font-medium">
                              {eligible.label}.
                            </strong>{" "}
                            {eligible.detail}
                          </p>
                        );
                      })()}
                      {!s.unifiedError && (
                        <p className="text-muted-foreground text-xs">
                          {
                            unifiedAttention({
                              unifiedAirtableRecordId:
                                s.unifiedAirtableRecordId,
                              unifiedSentAt:
                                s.unifiedSentAt?.toISOString() ?? null,
                              unifiedError: null,
                            }).detail
                          }
                        </p>
                      )}
                      {s.unifiedError && (
                        <p className="text-destructive text-xs">
                          Unified: {s.unifiedError}
                        </p>
                      )}
                      {s.reviewReason && (
                        <p className="text-muted-foreground text-xs">
                          {s.reviewReason}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                Recent journals ({project.journalEntries.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {project.journalEntries.length === 0 ? (
                <p className="text-sm text-muted-foreground">No journals.</p>
              ) : (
                <ol className="divide-y" role="list">
                  {project.journalEntries.map((j) => (
                    <li
                      key={j.id}
                      className="flex justify-between gap-3 py-2 text-sm"
                    >
                      <span className="font-medium">{j.title}</span>
                      <span className="text-muted-foreground">
                        {j.entryDate.toLocaleDateString("en-GB")}
                        {j.capturedSeconds !== null &&
                          ` · ${(j.capturedSeconds / 3600).toFixed(2)}h`}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4 lg:col-span-4">
          <ProjectDetailForms
            projectId={project.id}
            projectTitle={project.title}
            flaggedAt={project.flaggedAt?.toISOString() ?? null}
            flaggedReason={project.flaggedReason}
            doubleDipYsws={project.doubleDipYsws}
            doubleDipMatchedOn={project.doubleDipMatchedOn}
            doubleDipCheckedAt={
              project.doubleDipCheckedAt?.toISOString() ?? null
            }
            memberSubmissions={memberSubmissions}
          />
          <PermanentRejectionCard
            projectId={project.id}
            rejectedAt={project.permanentlyRejectedAt?.toISOString() ?? null}
            rejectedReason={project.permanentlyRejectedReason}
          />

          <TeamCard projectId={project.id} members={rosterMembers} />

          <Card>
            <CardHeader>
              <CardTitle>Maker</CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <Detail label="Name">
                  {makerName}
                </Detail>
                <Detail label="Email">{maker.email ?? "Not set"}</Detail>
                <Detail label="Slack ID">{maker.slackId ?? "Not set"}</Detail>
                <Detail label="HCA ID">{maker.hcaId ?? "Not set"}</Detail>
                <Detail label="Hackatime UID">
                  {maker.hackatimeUid ?? "Not set"}
                </Detail>
                <Detail label="Credits">{maker.creditsBalance}</Detail>
                <Detail label="Joined">
                  {maker.createdAt.toLocaleDateString("en-GB")}
                </Detail>
                <Detail label="Flagged projects">
                  {maker.flaggedProjects.length}
                </Detail>
              </dl>
              {maker.flaggedProjects.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm" role="list">
                  {maker.flaggedProjects.map((f) => (
                    <li key={f.id}>
                      <Link
                        href={`/admin/projects/${f.id}`}
                        className="underline underline-offset-4"
                      >
                        {f.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Button
                className="mt-4"
                variant="outline"
                render={<Link href={`/admin/users/${maker.id}`} />}
              >
                Open maker
              </Button>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
