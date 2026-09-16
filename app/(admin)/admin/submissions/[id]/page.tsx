import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";
import { creditsForHours } from "@/lib/helpers";
import PageHeader from "@/components/console/page-header";
import ReviewForm from "./ReviewForm";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ExternalLinkIcon, TimerIcon } from "lucide-react";

export default async function AdminSubmissionReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, "ADMIN")) redirect("/admin");

  const { id } = await params;
  const submission = await prisma.submission.findUnique({
    where: { id },
    include: {
      user: { select: { name: true, email: true } },
      reviewer: { select: { name: true, email: true } },
      project: {
        select: {
          aiDeclaration: true,
          githubUrl: true,
          demoUrl: true,
          hackatimeProject: true,
        },
      },
      _count: { select: { votes: true } },
    },
  });
  if (!submission) {
    redirect("/admin/submissions");
  }

  const credits = submission.hackatimeHours
    ? creditsForHours(submission.hackatimeHours)
    : 0;

  return (
    <>
      <PageHeader
        title={submission.title}
        description={`${submission.user?.name ?? submission.user?.email ?? "Unknown"} · ${new Intl.DateTimeFormat(
          "en-GB",
          { day: "numeric", month: "short", year: "numeric" },
        ).format(submission.createdAt)} · ${submission._count.votes} vote${
          submission._count.votes === 1 ? "" : "s"
        }`}
        backHref="/admin/submissions"
        backLabel="Back to submissions"
        actions={
          submission.status !== "SUBMITTED" ? (
            <Button variant="outline" disabled>
              {submission.status.charAt(0) +
                submission.status.slice(1).toLowerCase()}
            </Button>
          ) : undefined
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle>Project details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {submission.description ? (
                <p className="text-sm leading-relaxed">
                  {submission.description}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">No description.</p>
              )}

              <div className="flex flex-wrap gap-2">
                {submission.project?.githubUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={submission.project.githubUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  >
                    <ExternalLinkIcon />
                    Code
                  </Button>
                )}
                {submission.project?.demoUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    render={
                      <a
                        href={submission.project.demoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  >
                    <ExternalLinkIcon />
                    Live demo
                  </Button>
                )}
                {submission.project?.hackatimeProject && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs text-muted-foreground">
                    <TimerIcon className="size-3.5" />
                    hackatime: {submission.project.hackatimeProject}
                  </span>
                )}
              </div>

              {submission.noteForReviewer && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                    Note to reviewer
                  </p>
                  <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-amber-950">
                    {submission.noteForReviewer}
                  </p>
                </div>
              )}

              {submission.project?.aiDeclaration && (
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    AI declaration
                  </p>
                  <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap">
                    {submission.project.aiDeclaration}
                  </p>
                </div>
              )}

              {submission.reviewReason && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                    Review reason
                  </p>
                  <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-emerald-950">
                    {submission.reviewReason}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle>Credits</CardTitle>
              <CardDescription>
                Based on tracked Hackatime hours at submit time.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {submission.hackatimeHours !== null ? (
                <p>
                  Snapshot:{" "}
                  <strong className="tabular-nums">
                    {submission.hackatimeHours} hours
                  </strong>{" "}
                  →{" "}
                  <strong className="tabular-nums">{credits} credits</strong>
                </p>
              ) : (
                <p className="text-muted-foreground">
                  No Hackatime hours were snapshotted for this submission.
                </p>
              )}
              {submission.creditsAwarded !== null && (
                <p>
                  Awarded:{" "}
                  <strong className="tabular-nums">
                    {submission.creditsAwarded} credits
                  </strong>
                </p>
              )}
              {submission.reviewedAt && (
                <p className="text-xs text-muted-foreground">
                  Reviewed by {submission.reviewer?.name ?? "unknown"} ·{" "}
                  {new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }).format(submission.reviewedAt)}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Decision</CardTitle>
            </CardHeader>
            <CardContent>
              <ReviewForm
                submissionId={submission.id}
                alreadyReviewed={submission.status !== "SUBMITTED"}
                defaultHours={submission.hackatimeHours}
                defaultCredits={credits}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
