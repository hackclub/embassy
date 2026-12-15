import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { projectTrackIsHardware } from "@/lib/project-track";
import { listProjectJournal, projectEditState } from "@/lib/journal-entries";
import MeNav from "../../MeNav";
import { projectHref } from "../../projectHref";
import { getLinkedLapse } from "@/lib/lapse";
import JournalPanel from "../journalPanel";
import LapseStatusNotice from "../lapseStatusNotice";
import type { JournalEntryData } from "../journalTypes";

const underReviewReason =
  "This project is under review, so its journal can't be changed right now.";
const shippedReason =
  "This entry was part of a submission, so it can't be changed.";
const teammateReason = "Only the maker who wrote this entry can change it.";

export default async function JournalPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ lapse?: string | string[] }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { projectId } = await params;
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      deletedAt: null,
      OR: [{ userId: user.id }, { members: { some: { userId: user.id } } }],
    },
    select: { id: true, title: true, track: true },
  });
  if (!project) notFound();
  // this journal is the hardware flow; software projects keep their existing one
  if (!projectTrackIsHardware(project.track)) redirect(projectHref(project.id));

  const lapseParam = (await searchParams).lapse;
  const lapseStatus = Array.isArray(lapseParam) ? lapseParam[0] : lapseParam;
  const [entries, state, linkedLapse] = await Promise.all([
    listProjectJournal(project.id, user.id),
    projectEditState(project.id),
    getLinkedLapse(user.id),
  ]);

  const entryCards: JournalEntryData[] = entries.map((entry) => ({
    id: entry.id,
    title: entry.title,
    content: entry.content,
    entryDateLabel: entry.entryDate.toLocaleDateString("en-GB", {
      timeZone: "UTC",
    }),
    isoDate: entry.entryDate.toISOString().slice(0, 10),
    imageUrls: entry.imageUrls,
    unrecordedSeconds: entry.unrecordedSeconds,
    entrySeconds: entry.entrySeconds,
    lapseSeconds: entry.lapses.reduce(
      (sum, clip) => sum + clip.durationSeconds,
      0,
    ),
    lapses: entry.lapses,
    editable: entry.editable,
    lockedReason: entry.editable
      ? null
      : state.underReview
        ? underReviewReason
        : entry.mine
          ? shippedReason
          : teammateReason,
  }));

  return (
    <>
      <MeNav />
      <Link
        href={projectHref(project.id)}
        className="mt-2 inline-flex min-h-11 items-center gap-1 px-1 text-sm text-govuk-text-muted hover:text-govuk-black dark:hover:text-white"
      >
        <span aria-hidden="true">←</span> {project.title}
      </Link>
      <LapseStatusNotice
        status={lapseStatus}
        linked={Boolean(linkedLapse)}
        returnTo={`/me/journal/${project.id}`}
      />
      <JournalPanel
        projectId={project.id}
        entries={entryCards}
        journalLocked={state.underReview}
      />
    </>
  );
}
