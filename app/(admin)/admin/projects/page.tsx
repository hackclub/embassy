import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { preferredName } from "@/lib/user-name";
import PageHeader from "@/components/console/page-header";
import AdminProjectsClient from "./AdminProjectsClient";

export default async function AdminProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ flagged?: string; status?: string; q?: string }>;
}) {
  const user = await requireAdminPage();
  const canViewPII = hasPIIAccess(user.role);

  const { flagged } = await searchParams;

  const onlyFlagged = flagged === "1";

  const projects = await prisma.project.findMany({
    where: onlyFlagged ? { flaggedAt: { not: null } } : undefined,
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      user: {
        select: {
          id: true,
          ...(canViewPII ? { name: true } : { name: false }),
          displayName: true,
          email: true,
          slackId: true,
          flaggedProjects: { select: { id: true }, take: 1 },
        },
      },
      submissions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          createdAt: true,
          ariPhase: true,
          ariDecision: true,
          ariSubmissionId: true,
          ariSendError: true,
          creditsAwarded: true,
          hackatimeHours: true,
          ariFraudVerdict: true,
          ariFraudTrustScore: true,
        },
      },
      _count: { select: { journalEntries: true, submissions: true } },
    },
  });

  const rows = projects.map((p) => {
    const submission = p.submissions[0] ?? null;
    const legalName = (p.user as { name?: string | null }).name ?? null;
    const userLabel = preferredName(
      { displayName: p.user.displayName, name: legalName, email: p.user.email },
      "Unknown",
    );
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      githubUrl: p.githubUrl,
      demoUrl: p.demoUrl,
      hackatimeProjects: p.hackatimeProjects,
      aiDeclaration: p.aiDeclaration,
      thumbnailUrl: p.thumbnailUrl,
      flaggedAt: p.flaggedAt?.toISOString() ?? null,
      flaggedReason: p.flaggedReason,
      doubleDipYsws: p.doubleDipYsws,
      doubleDipMatchedOn: p.doubleDipMatchedOn,
      doubleDipCheckedAt: p.doubleDipCheckedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      journalCount: p._count.journalEntries,
      submissionCount: p._count.submissions,
      user: {
        id: p.user.id,
        name: userLabel,
        email: p.user.email,
        slackId: p.user.slackId,
        hasFlaggedProject: p.user.flaggedProjects.length > 0,
      },
      submission: submission
        ? {
            id: submission.id,
            status: submission.status,
            ariPhase: submission.ariPhase,
            ariDecision: submission.ariDecision,
            forwarded: submission.ariSubmissionId !== null,
            ariSendError: submission.ariSendError,
            creditsAwarded: submission.creditsAwarded,
            hackatimeHours: submission.hackatimeHours,
            fraudVerdict: submission.ariFraudVerdict,
            fraudTrustScore: submission.ariFraudTrustScore,
            createdAt: submission.createdAt.toISOString(),
          }
        : null,
    };
  });

  const flaggedUserIds = new Set(
    (
      await prisma.project.findMany({
        where: { flaggedAt: { not: null } },
        select: { userId: true },
      })
    ).map((p) => p.userId),
  );
  for (const row of rows) {
    row.user.hasFlaggedProject = flaggedUserIds.has(row.user.id);
  }

  const flaggedCount = await prisma.project.count({
    where: { flaggedAt: { not: null } },
  });

  return (
    <>
      <PageHeader
        title="Projects"
        description={`${rows.length} project${rows.length === 1 ? "" : "s"}${onlyFlagged ? " (flagged only)" : ""} · ${flaggedCount} flagged overall.`}
      />
      <AdminProjectsClient projects={rows} initialFlaggedOnly={onlyFlagged} />
    </>
  );
}