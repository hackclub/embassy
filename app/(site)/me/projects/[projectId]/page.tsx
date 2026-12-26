import { Suspense } from "react";
import IntentLink from "@/app/components/IntentLink";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { submissionsOpen } from "@/lib/submissions-open";
import { projectTrackIsHardware } from "@/lib/project-track";
import { shipsJournalOnly } from "@/lib/team-submission";
import { hardwareJournalSeconds } from "@/lib/journal-lapse";
import { paidShipsBeforeRemake } from "@/lib/remadeProject";
import { reshipSelection } from "@/lib/reshipSelection";
import { reviewedLinks } from "@/lib/shipLinks";
import { loadProjectCards } from "../../loadProjectCards";
import { decideProjectAccess } from "./projectAccess";
import EarlierNotes from "./EarlierNotes";
import { loadEarlierNotes } from "./loadEarlierNotes";
import PilotCompanion from "../../home/PilotCompanion";
import MeNav from "../../MeNav";
import ProjectDetail from "../../ProjectDetail";
import { projectHref } from "../../projectHref";
import { ToastProvider } from "@/components/console/toaster";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { projectId } = await params;
  const projectRow = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: {
      userId: true,
      githubUrl: true,
      hackatimeProjects: true,
      permanentlyRejectedAt: true,
      permanentlyRejectedReason: true,
      members: { select: { userId: true } },
      submissions: {
        orderBy: { createdAt: "desc" },
        select: { id: true, userId: true, status: true, ariPhase: true, reviewReason: true, shippedDemoUrl: true, shippedThumbnailUrl: true },
      },
    },
  });
  if (!projectRow) notFound();
  const access = decideProjectAccess({
    viewerId: user.id,
    viewerRole: user.role,
    ownerId: projectRow.userId,
    memberIds: projectRow.members.map((member) => member.userId),
  });
  if (!access) notFound();
  const readOnly = access === "readOnly";
  // a superadmin sees the project as its owner does, never as themselves
  const subjectUserId = readOnly ? projectRow.userId : user.id;

  const approvedShippers = projectRow.submissions
    .filter((row) => row.status === "ACCEPTED")
    .map((row) => row.userId);
  const latestSubmission = projectRow.submissions[0];

  const [[loadedProject], viewerHasApprovedShip, earlierNotes, hcaRow] = await Promise.all([
    loadProjectCards(subjectUserId, projectId),
    approvedShippers.includes(subjectUserId) ||
      paidShipsBeforeRemake(prisma, projectId, [subjectUserId], {
        id: projectId,
        githubUrl: projectRow.githubUrl,
      }).then((ships) => ships.length > 0),
    loadEarlierNotes(user.id, projectId, {
      submissionId: latestSubmission?.id ?? null,
      note: latestSubmission?.reviewReason ?? null,
    }),
    readOnly
      ? null
      : prisma.user.findUnique({
          where: { id: user.id },
          select: {
            birthdate: true,
            addressLine1: true,
            addressCity: true,
            addressCountry: true,
          },
        }),
  ]);
  if (!loadedProject) notFound();
  const project = readOnly
    ? { ...loadedProject, viewerIsOwner: false }
    : loadedProject;

  const hardware = projectTrackIsHardware(project.track);
  const [journalOnly, embassyJournalSeconds] = await Promise.all([
    hardware && shipsJournalOnly(project, subjectUserId),
    // hardware without a legacy journal url is timed by its Embassy journal entries
    hardware && !project.journalUrl
      ? hardwareJournalSeconds(subjectUserId, project.id).then((journal) => journal.seconds)
      : null,
  ]);

  const reship =
    viewerHasApprovedShip && !readOnly
      ? await reshipSelection(
          { id: projectId, hackatimeProjects: projectRow.hackatimeProjects },
          user.id,
          undefined,
        ).then(({ selected, locked }) => ({
          hackatimeProjects: selected,
          lockedProjects: locked,
          // links sent back with changes requested are kept for the next try
          ...reviewedLinks(latestSubmission?.status === "REJECTED" ? latestSubmission : {}, project),
        }))
      : null;

  const missingHcaDetails =
    !readOnly &&
    (!hcaRow?.birthdate ||
      !hcaRow.addressLine1 ||
      !hcaRow.addressCity ||
      !hcaRow.addressCountry);

  return (
    <>
      <MeNav />
      <IntentLink
        href="/me/projects"
        className="mt-2 inline-flex min-h-11 items-center gap-1 px-1 text-sm text-govuk-text-muted hover:text-govuk-black dark:hover:text-white"
      >
        <span aria-hidden="true">←</span> projects
      </IntentLink>
      <ToastProvider>
        <ProjectDetail
          project={project}
          submissionsOpen={submissionsOpen()}
          missingHcaDetails={missingHcaDetails}
          journalOnly={journalOnly}
          embassyJournalSeconds={embassyJournalSeconds}
          projectHasApprovedShip={approvedShippers.length > 0}
          viewerHasApprovedShip={viewerHasApprovedShip}
          reship={reship}
          readOnly={readOnly}
          permanentlyRejected={Boolean(projectRow.permanentlyRejectedAt)}
          permanentlyRejectedReason={projectRow.permanentlyRejectedReason}
          ariPhase={latestSubmission?.ariPhase ?? null}
          earlierNotes={<EarlierNotes notes={earlierNotes} />}
        />
      </ToastProvider>
      {!readOnly && (
        <Suspense fallback={null}>
          <PilotCompanion userId={user.id} currentPath={projectHref(project.id)} />
        </Suspense>
      )}
    </>
  );
}
