import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { submissionsOpen } from "@/lib/submissions-open";
import { projectTrackIsHardware } from "@/lib/project-track";
import { shipsJournalOnly } from "@/lib/team-submission";
import { hardwareJournalSeconds } from "@/lib/journal-lapse";
import { loadProjectCards } from "../../loadProjectCards";
import MeNav from "../../MeNav";
import ProjectDetail from "../../ProjectDetail";
import { ToastProvider } from "@/components/console/toaster";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { projectId } = await params;
  const [project] = await loadProjectCards(user.id, projectId);
  if (!project) notFound();

  const hardware = projectTrackIsHardware(project.track);
  const journalOnly = hardware && (await shipsJournalOnly(project, user.id));
  // hardware without a legacy journal url is timed by its Embassy journal entries
  const embassyJournalSeconds =
    hardware && !project.journalUrl
      ? (await hardwareJournalSeconds(user.id, project.id)).seconds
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

  const latestSubmission = await prisma.submission.findFirst({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    select: { ariPhase: true },
  });

  const hcaRow = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      birthdate: true,
      addressLine1: true,
      addressCity: true,
      addressCountry: true,
    },
  });
  const missingHcaDetails =
    !hcaRow?.birthdate ||
    !hcaRow.addressLine1 ||
    !hcaRow.addressCity ||
    !hcaRow.addressCountry;

  return (
    <>
      <MeNav />
      <Link
        href="/me/projects"
        className="mt-2 inline-flex min-h-11 items-center gap-1 px-1 text-sm text-govuk-text-muted hover:text-govuk-black dark:hover:text-white"
      >
        <span aria-hidden="true">←</span> projects
      </Link>
      <ToastProvider>
        <ProjectDetail
          project={project}
          submissionsOpen={submissionsOpen()}
          missingHcaDetails={missingHcaDetails}
          journalOnly={journalOnly}
          embassyJournalSeconds={embassyJournalSeconds}
          projectHasApprovedShip={approvedShippers.length > 0}
          viewerHasApprovedShip={approvedShippers.includes(user.id)}
          permanentlyRejected={Boolean(shipHistory?.permanentlyRejectedAt)}
          permanentlyRejectedReason={
            shipHistory?.permanentlyRejectedReason ?? null
          }
          ariPhase={latestSubmission?.ariPhase ?? null}
        />
      </ToastProvider>
    </>
  );
}
