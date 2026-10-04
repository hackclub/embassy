import { requireAdminPage } from "@/lib/guards";
import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import {
  deflationAttention,
  eligibilityAttention,
  unifiedAttention,
} from "@/lib/services/admin-attention";
import PageHeader from "@/components/console/page-header";
import ProjectDetailForms from "./ProjectDetailForms";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b py-2 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="max-w-md text-right text-sm font-medium break-words">
        {children}
      </dd>
    </div>
  );
}

function ExternalLink({ href, label }: { href: string | null; label: string }) {
  if (!href) return <span className="text-muted-foreground">—</span>;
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

  // `name` is the maker's legal name, so it is selected only for a superadmin.
  // The column stays out of the query entirely for an ADMIN rather than being
  // masked at render time, so the two renders below can treat it as absent.
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          ...(canViewPII ? { name: true } : { name: false }),
          displayName: true,
          email: true,
          // HCA eligibility. Stored and mirrored to Airtable but enforced by
          // nothing until the push started refusing on an explicit false.
          yswsEligible: true,
          slackId: true,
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
          status: true,
          createdAt: true,
          reviewedAt: true,
          reviewReason: true,
          ariSubmissionId: true,
          ariPhase: true,
          ariDecision: true,
          ariSendError: true,
          creditsAwarded: true,
          hackatimeHours: true,
          // What the reviewer actually approved, which is what credits were paid
          // on. Null on approvals that arrived without a figure.
          ariApprovedHours: true,
          hackatimeSourceUid: true,
          hackatimeSourceProjects: true,
          hackatimeSourceStartDate: true,
          unifiedAirtableRecordId: true,
          unifiedSentAt: true,
          unifiedError: true,
        },
      },
    },
  });
  if (!project) redirect("/admin/projects");

  // Whether each approval carried a stated reason for cutting hours.
  //
  // Read from AuditLog.afterValue rather than a column of its own: the webhook
  // already writes `unexplainedDeflation` there for every approval, so a
  // dedicated nullable boolean would be a second place to keep in sync for one
  // bit. `afterValue` is jsonb, so this is one indexed lookup on
  // (entityType, entityId) rather than a scan.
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
      if (value?.unexplainedDeflation === true) unexplainedDeflations.add(row.entityId);
    }
  }

  // The conditional select above makes `name` optional in Prisma's result type
  // on the non-PII branch; normalize it to null once so both renders below read
  // as ordinary nullable data. `displayName` (the community handle) and email
  // stay visible to an ADMIN.
  const maker = project.user as typeof project.user & { name?: string | null };
  const legalName = maker.name ?? null;
  const latest = project.submissions[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={project.title}
        description={`Project for ${maker.displayName ?? legalName ?? maker.email ?? "unknown maker"}`}
        backHref="/admin/projects"
        backLabel="All projects"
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
                  <ExternalLink href={project.githubUrl} label={project.githubUrl ?? "—"} />
                </Detail>
                <Detail label="Demo URL">
                  <ExternalLink href={project.demoUrl} label={project.demoUrl ?? "—"} />
                </Detail>
                <Detail label="Thumbnail">
                  {project.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={project.thumbnailUrl}
                      alt=""
                      className="max-h-32 rounded border"
                    />
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </Detail>
                <Detail label="Hackatime projects">
                  {project.hackatimeProjects.length > 0
                    ? project.hackatimeProjects.join(", ")
                    : "—"}
                </Detail>
                <Detail label="AI declaration">
                  {project.aiDeclaration ?? "—"}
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
                        <span className="font-semibold">{s.status}</span>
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
                          {s.hackatimeSourceProjects.join(", ") || "—"}
                          {s.hackatimeSourceStartDate
                            ? ` (since ${s.hackatimeSourceStartDate})`
                            : ""}
                        </p>
                      )}
                      {s.ariSendError && (
                        <p className="text-destructive text-xs">{s.ariSendError}</p>
                      )}
                      {/* A cut the reviewer gave no reason for is the one thing
                          here an admin can still act on: credits have already
                          been paid on the lower figure, so appealing is the only
                          remedy left. */}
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
                            <strong className="font-medium">{cut.label}.</strong>{" "}
                            {cut.detail}
                          </p>
                        );
                      })()}
                      {(() => {
                        const eligible = eligibilityAttention(project.user.yswsEligible);
                        if (!eligible) return null;
                        return (
                          <p
                            className={
                              eligible.tone === "error"
                                ? "text-destructive text-xs"
                                : "text-muted-foreground text-xs"
                            }
                          >
                            <strong className="font-medium">{eligible.label}.</strong>{" "}
                            {eligible.detail}
                          </p>
                        );
                      })()}
                      {/* A submission that never reached Unified is the normal
                          case — only an accepted, Ari-approved final is
                          forwarded — so the resting state is stated as a plain
                          fact, never as a warning. The record id is an
                          Airtable row pointer, not maker PII. */}
                      {!s.unifiedError && (
                        <p className="text-muted-foreground text-xs">
                          {unifiedAttention({
                            unifiedAirtableRecordId: s.unifiedAirtableRecordId,
                            unifiedSentAt:
                              s.unifiedSentAt?.toISOString() ?? null,
                            // Already branched on above: this branch only runs
                            // when there is no error, and the error line below
                            // stays the single error signal.
                            unifiedError: null,
                          }).detail}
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
              <CardTitle>Recent journals ({project.journalEntries.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {project.journalEntries.length === 0 ? (
                <p className="text-sm text-muted-foreground">No journals.</p>
              ) : (
                <ol className="divide-y" role="list">
                  {project.journalEntries.map((j) => (
                    <li key={j.id} className="flex justify-between gap-3 py-2 text-sm">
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
            doubleDipCheckedAt={project.doubleDipCheckedAt?.toISOString() ?? null}
            latestSubmission={
              latest
                ? {
                    id: latest.id,
                    status: latest.status,
                    ariSendError: latest.ariSendError,
                    unifiedAirtableRecordId: latest.unifiedAirtableRecordId,
                    unifiedSentAt: latest.unifiedSentAt?.toISOString() ?? null,
                    unifiedError: latest.unifiedError,
                  }
                : null
            }
          />

          <Card>
            <CardHeader>
              <CardTitle>Maker</CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <Detail label="Name">{maker.displayName ?? legalName ?? "—"}</Detail>
                <Detail label="Email">{maker.email ?? "—"}</Detail>
                <Detail label="Slack ID">{maker.slackId ?? "—"}</Detail>
                <Detail label="HCA ID">{maker.hcaId ?? "—"}</Detail>
                <Detail label="Hackatime UID">{maker.hackatimeUid ?? "—"}</Detail>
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
              <ButtonLink href={`/admin/users/${maker.id}`}>
                Open maker
              </ButtonLink>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ButtonLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="mt-4 inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium hover:bg-accent"
    >
      {children}
    </Link>
  );
}