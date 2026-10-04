import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import PageHeader from "@/components/console/page-header";
import AdminProjectsClient from "./AdminProjectsClient";

/** Every project, newest first, with maker and latest submission. One query, no N+1. */
export default async function AdminProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ flagged?: string; status?: string; q?: string }>;
}) {
  const user = await requireAdminPage();
  const canViewPII = hasPIIAccess(user.role);

  const { flagged } = await searchParams;

  // "flagged" is a real filter, not a client toggle, so the URL is shareable.
  const onlyFlagged = flagged === "1";

  const projects = await prisma.project.findMany({
    where: onlyFlagged ? { flaggedAt: { not: null } } : undefined,
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      user: {
        select: {
          id: true,
          // `name` is the maker's legal name, so it is selected only for a
          // superadmin. The rows below are handed to a client component, which
          // means a redacted render would still ship the name in the RSC
          // payload — the column has to stay out of the query.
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
        },
      },
      _count: { select: { journalEntries: true, submissions: true } },
    },
  });

  const rows = projects.map((p) => {
    const submission = p.submissions[0] ?? null;
    // Prisma omits columns selected as `false`, so on the non-PII branch the
    // conditional select above leaves `name` out of the type entirely. Coerce
    // once here to keep the fallback chain below reading as ordinary nullable
    // data: null means "withheld", not "never set".
    const legalName = (p.user as { name?: string | null }).name ?? null;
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
        // `displayName` is the community handle and stays visible to an ADMIN;
        // the legal name only joins the chain when this caller may read it, so
        // an ADMIN still falls through to the email.
        name: p.user.displayName ?? legalName ?? p.user.email ?? "Unknown",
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