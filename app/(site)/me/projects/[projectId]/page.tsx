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
    select: { userId: true, members: { select: { userId: true } } },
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

  const [loadedProject] = await loadProjectCards(subjectUserId, projectId);
  if (!loadedProject) notFound();
  const project = readOnly
    ? { ...loadedProject, viewerIsOwner: false }
    : loadedProject;

  const hardware = projectTrackIsHardware(project.track);
  const journalOnly =
    hardware && (await shipsJournalOnly(project, subjectUserId));
  // hardware without a legacy journal url is timed by its Embassy journal entries
  const embassyJournalSeconds =
    hardware && !project.journalUrl
      ? (await hardwareJournalSeconds(subjectUserId, project.id)).seconds
      : null;

  const shipHistory = await prisma.project.findUnique({
    where: { id: project.id },
    select: {
      permanentlyRejectedAt: true,
      permanentlyRejectedReason: true,
      submissions: { where: { status: "ACCEPTED" }, select: { userId: true } },
    },
  });
  const approvedShippers = (shipHistory?.submissions ?? []).map(
    (row) => row.userId,
  );

  const viewerHasApprovedShip =
    approvedShippers.includes(subjectUserId) ||
    (await paidShipsBeforeRemake(prisma, project.id, [subjectUserId])).length >
      0;

  const latestSubmission = await prisma.submission.findFirst({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, ariPhase: true },
  });

  const earlierNotes = await loadEarlierNotes(user.id, project.id, {
    submissionId: latestSubmission?.id ?? null,
    note: project.reviewReason,
  });

  const hcaRow = readOnly
    ? null
    : await prisma.user.findUnique({
        where: { id: user.id },
        select: {
          birthdate: true,
          addressLine1: true,
          addressCity: true,
          addressCountry: true,
        },
      });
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
          readOnly={readOnly}
          permanentlyRejected={Boolean(shipHistory?.permanentlyRejectedAt)}
          permanentlyRejectedReason={
            shipHistory?.permanentlyRejectedReason ?? null
          }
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
