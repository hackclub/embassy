import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import PageHeader from "@/components/console/page-header";
import type { Prisma } from "@/generated/prisma/client";
import AdminProjectsClient from "./AdminProjectsClient";

const pageSize = 200;

function realNameFilters(query: string): Prisma.ProjectWhereInput[] {
  return [
    { user: { displayName: { contains: query, mode: "insensitive" } } },
    { user: { name: { contains: query, mode: "insensitive" } } }
  ];
}

export default async function AdminProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{
    flagged?: string;
    status?: string;
    q?: string;
    page?: string;
  }>;
}) {
  const user = await requireAdminPage();
  const canViewPII = hasPIIAccess(user.role);

  const { flagged, q: rawQuery, page } = await searchParams;

  const onlyFlagged = flagged === "1";
  const query = rawQuery?.trim() ?? "";
  const pageNumber = Math.max(1, Number.parseInt(page ?? "", 10) || 1);

  const where: Prisma.ProjectWhereInput = {
    ...(onlyFlagged ? { flaggedAt: { not: null } } : {}),
    ...(query
      ? {
          OR: [
            { title: { contains: query, mode: "insensitive" } },
            { hackatimeProjects: { has: query } },
            { user: { email: { contains: query, mode: "insensitive" } } },
            ...(canViewPII ? realNameFilters(query) : []),
            { user: { slackId: query } },
          ],
        }
      : {}),
  };

  const [projects, totalCount] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (pageNumber - 1) * pageSize,
      take: pageSize,
      include: {
        user: {
          select: {
            id: true,
            ...nameSelectFor(canViewPII),
            email: true,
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
    }),
    prisma.project.count({ where }),
  ]);

  const slackNames = await slackNamesFor(projects.map((p) => p.user.slackId));

  const rows = projects.map((p) => {
    const submission = p.submissions[0] ?? null;
    const userLabel = viewerName(p.user, slackNames, canViewPII);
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
        description={`${totalCount} project${totalCount === 1 ? "" : "s"}${onlyFlagged ? " (flagged only)" : ""}${query ? ` matching "${query}"` : ""} · ${flaggedCount} flagged overall.`}
      />
      <AdminProjectsClient
        projects={rows}
        initialFlaggedOnly={onlyFlagged}
        initialQuery={query}
        pageNumber={pageNumber}
        pageSize={pageSize}
        totalCount={totalCount}
      />
    </>
  );
}
