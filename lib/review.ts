// one file because every ship, update and team send has to agree on the same ari-compatible contract
import { AriApiError } from "@hackclub/ari";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { findRepoConflictMessage } from "@/lib/repoConflict";
import {
  clientForPlatform,
  platformForNewShip,
  platformHolding,
  platformLabel,
  type ReviewPlatform,
} from "@/lib/review-platform";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import { journalSeconds } from "@/lib/entry-seconds";
import {
  buildAriJournals,
  journalProgramMinutes,
  journalSnapshotEntry,
  skippedSummary,
} from "@/lib/ari-journals";
import {
  normalizeProjectTrack,
  projectTrackIsHardware,
  type ProjectTrack,
} from "./project-track";
import { ariCollaboratorsFor, withOwnerCollaborator } from "./team-submission";
import { isJournalReviewEnabled, journalReviewScope } from "./journalReview";
import { reshipReviewerNote } from "./reship";
import { reshipHourLimit } from "./reshipCap";
import { approvedShipsOf, countedFrom, startDatesJson } from "./reshipWindow";
import { reviewedLinks } from "./shipLinks";
import { entriesOfShip, shipsForJournal, unclearJournalMessage } from "./journalWindow";
import { SubmissionHeldError } from "./submission-accounting";
import { memberZineUrl } from "./zine";

const ARI_JOURNAL_QUERY_WINDOW = 400;

const ARI_MAX_HACKATIME_PROJECTS = 50;

export {
  PROJECT_TRACKS,
  projectTrackIsHardware,
  normalizeProjectTrack,
  type ProjectTrack,
} from "./project-track";

type TrackShipFields = { track: ProjectTrack; demo_url?: string };

// software ships must send demo_url; hardware may omit it.
export function projectTrackShipFields(project: {
  track?: unknown;
  demoUrl?: string | null;
}): TrackShipFields {
  const track = normalizeProjectTrack(project.track);
  const demoUrl = project.demoUrl?.trim();
  return track === "hardware"
    ? { track }
    : { track, ...(demoUrl ? { demo_url: demoUrl } : {}) };
}

const isProduction = process.env.NODE_ENV === "production";

const PENDING_PHASES = ARI_PENDING_PHASES;

export type AriSendResult =
  | {
      ok: true;
      ariId: string | null;
      updated?: boolean;
      duplicate?: boolean;
      journalReview?: boolean;
    }
  | { ok: false; error: string };

const updateMessage =
  "Project details updated from Embassy: repository, demo and image links.";

const ARI_EVIDENCE_BASE = ["commits"] as const;

const ARI_EVIDENCE_WITH_JOURNALS = ["commits", "devlog"] as const;

function isJournalRejection(error: unknown): boolean {
  if (!(error instanceof AriApiError)) return false;
  if (error.status !== 422 && error.code !== "invalid_payload") return false;
  return typeof error.field === "string" && error.field.startsWith("journals");
}

function describeSendFailure(error: unknown, platform: ReviewPlatform): string {
  const label = platformLabel(platform);
  if (error instanceof AriApiError) {
    const where =
      typeof error.field === "string" && error.field !== ""
        ? ` (${error.field})`
        : "";
    const hint = isJournalRejection(error)
      ? ` ${label} rejected the journal entries; the rest of the ship is valid, so it is being sent without them.`
      : "";
    return `${label} rejected this ship: ${error.code}${where} (HTTP ${error.status}).${hint}`.slice(
      0,
      300,
    );
  }
  return error instanceof Error
    ? error.message.slice(0, 300)
    : `Couldn't send to ${label}.`;
}

const ariSubmissionInclude = {
  user: {
    select: {
      email: true,
      displayName: true,
      slackId: true,
      hackatimeUid: true,
    },
  },
  project: {
    select: {
      title: true,
      description: true,
      githubUrl: true,
      demoUrl: true,
      journalUrl: true,
      hackatimeProjects: true,
      thumbnailUrl: true,
      track: true,
      aiDeclaration: true,
      flaggedAt: true,
      flaggedReason: true,
      _count: { select: { members: true } },
      zineUrl: true,
      userId: true,
      members: { select: { userId: true } },
      journalEntries: {
        orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
        take: ARI_JOURNAL_QUERY_WINDOW,
        select: {
          id: true,
          userId: true,
          projectId: true,
          title: true,
          content: true,
          entryDate: true,
          createdAt: true,
          capturedSeconds: true,
          unrecordedSeconds: true,
          lapses: {
            select: {
              lapseTimelapseId: true,
              durationSeconds: true,
              name: true,
              createdAt: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.SubmissionInclude;

type AriSubmission = Prisma.SubmissionGetPayload<{
  include: typeof ariSubmissionInclude;
}>;

type SentEntries = NonNullable<AriSubmission["project"]>["journalEntries"];

// buildAriJournals leaves other members' entries out anyway
async function shippedJournalEntries(
  submission: AriSubmission,
  entries: SentEntries,
): Promise<{ entries: SentEntries; unclear: boolean }> {
  const until = submission.createdAt;
  const isOwn = (entry: SentEntries[number]) => entry.userId === submission.userId;
  const written = entries
    .filter((entry) => !isOwn(entry) || entry.createdAt <= until)
    .map((entry) => ({
      ...entry,
      lapses: entry.lapses.filter((clip) => clip.createdAt <= until),
    }));
  const own = written.filter(isOwn);
  if (own.length === 0 || !submission.projectId) return { entries: written, unclear: false };
  const ships = await shipsForJournal(prisma, submission.userId, submission.projectId);
  const { counted, unclear } = entriesOfShip(own, ships, submission.id);
  return {
    entries: written.filter((entry) => !isOwn(entry) || counted.includes(entry)),
    unclear: unclear.length > 0,
  };
}

// the dates later than the program start that a reship's projects count from, as json
async function reshipStartDates(submission: AriSubmission): Promise<string | null> {
  const { projectId, hackatimeSourceUid } = submission;
  if (submission.reshipBaselineHours == null || !projectId || !hackatimeSourceUid) return null;
  const earlier = (await approvedShipsOf(prisma, projectId, submission.userId)).filter(
    (ship) => ship.createdAt < submission.createdAt,
  );
  return startDatesJson(
    submission.hackatimeSourceProjects.map((name) => ({
      name,
      from: countedFrom(earlier, hackatimeSourceUid, name),
    })),
  );
}

async function newHoursForNote(submission: AriSubmission): Promise<number | null> {
  if (submission.reshipBaselineHours == null) return null;
  try {
    return await reshipHourLimit(prisma, submission);
  } catch (error) {
    if (error instanceof SubmissionHeldError) return null;
    throw error;
  }
}

async function buildAriPayload(submission: AriSubmission, update: boolean) {
  const { user } = submission;
  const project = submission.project && {
    ...submission.project,
    ...reviewedLinks(submission, submission.project),
  };
  const fail = (error: string) => ({ ok: false as const, error });
  if (!user.email || !user.slackId) {
    return fail("Link your Slack account and email before submitting.");
  }
  if (!project?.githubUrl) return fail("Add a code URL before submitting.");
  const repoConflict = await findRepoConflictMessage({
    githubUrl: project.githubUrl,
    makerId: submission.userId,
    projectId: submission.projectId
  });
  if (repoConflict) return fail(repoConflict);
  const { entries: journalEntries, unclear } = await shippedJournalEntries(
    submission,
    project.journalEntries ?? [],
  );
  if (unclear) return fail(unclearJournalMessage);
  if (projectTrackIsHardware(project.track)) {
    // hardware shipped before journals were required still carries hackatime
    const embassyJournalTime = journalSeconds(journalEntries);
    if (
      submission.hackatimeWaived &&
      !journalSnapshotEntry(submission) &&
      embassyJournalTime === 0
    ) {
      return fail(
        "Add your journal.md and the hours it covers before submitting, so the reviewer has time to approve.",
      );
    }
  } else if (!project.demoUrl) {
    return fail("Add a demo URL before submitting.");
  }
  const thumbnailUrl =
    resolvePublicImageUrl(project.thumbnailUrl) ??
    (isProduction ? null : "https://avatars.githubusercontent.com/u/0?v=4");
  if (!thumbnailUrl) {
    return fail("Add a thumbnail image before submitting.");
  }
  if (
    !submission.hackatimeWaived &&
    (!submission.hackatimeSourceUid ||
      submission.hackatimeSourceProjects.length === 0 ||
      !submission.hackatimeSourceStartDate)
  ) {
    return fail(
      "An admin must verify this legacy submission's original Hackatime source before sending.",
    );
  }

  const team = await ariCollaboratorsFor(
    submission.id,
    ARI_MAX_HACKATIME_PROJECTS,
  );
  if (!team.ok) return fail(team.error);

  const snapshotEntry = journalSnapshotEntry(submission);
  // the snapshot is appended after the cap, so it needs its own slot
  const journalResult = buildAriJournals(
    journalEntries,
    { projectId: submission.projectId ?? "", userId: submission.userId },
    snapshotEntry ? 1 : 0,
  );
  const journalNote = skippedSummary(journalResult);
  const ownerEmail = user.email;
  // ari rejects journals on a team ship unless each names its author; all are the owner's
  const journals = (
    snapshotEntry
      ? [...journalResult.journals, snapshotEntry]
      : journalResult.journals
  ).map((journal) => ({ ...journal, email: ownerEmail }));

  const omittedHackatimeProjects =
    submission.hackatimeSourceProjects.length - ARI_MAX_HACKATIME_PROJECTS;

  // ari refuses a ship with no time source and treats 0 as none; the award
  // subtracts program time, so this minute never pays out
  const journalMinutes = journalProgramMinutes(submission);
  const needsPlaceholderTime =
    journalMinutes === 0 &&
    submission.hackatimeSourceProjects.length === 0 &&
    journals.length === 0 &&
    !team.collaborators.some(
      (collaborator) => (collaborator.hackatime_projects?.length ?? 0) > 0,
    );
  const placeholderTime = { program_minutes: 1 };
  const ownerTime =
    journalMinutes > 0 ? { program_minutes: journalMinutes } : {};
  const ownerHackatime = {
    ...(submission.hackatimeSourceUid
      ? { hackatime_id: submission.hackatimeSourceUid }
      : {}),
    ...(submission.hackatimeSourceProjects.length > 0
      ? {
          hackatime_projects: submission.hackatimeSourceProjects.slice(
            0,
            ARI_MAX_HACKATIME_PROJECTS,
          ),
        }
      : {}),
  };
  const ownerName = user.displayName ?? user.email;
  const collaborators = withOwnerCollaborator(
    {
      email: ownerEmail,
      name: ownerName,
      slack_id: user.slackId,
      ...ownerHackatime,
      ...ownerTime,
    },
    team.collaborators,
  ).map((collaborator, index) =>
    needsPlaceholderTime && index === 0
      ? { ...collaborator, ...placeholderTime }
      : collaborator,
  );
  const isShared = collaborators.length > 0;

  const reshipNote = reshipReviewerNote(
    submission.reshipBaselineHours,
    await newHoursForNote(submission),
    submission.hackatimeWaived && submission.measuredJournalSeconds == null,
  );
  const countedFromDates = await reshipStartDates(submission);
  const zineUrl = memberZineUrl(project);
  const payload = {
    external_id: submission.id,
    title: submission.title,
    description:
      submission.description ?? project.description ?? submission.title,
    maker: {
      email: user.email,
      name: ownerName,
      slack_id: user.slackId,
      ...(submission.hackatimeSourceUid
        ? { hackatime_id: submission.hackatimeSourceUid }
        : {}),
      ...(!isShared ? ownerTime : {}),
      ...(needsPlaceholderTime && !isShared ? placeholderTime : {}),
    },
    ...(isShared ? { collaborators } : {}),
    repo_url: project.githubUrl,
    // AriShipInput narrows on track; hardware is the only branch with demo_url.
    ...(projectTrackShipFields(project) as {
      track: "hardware";
      demo_url?: string;
    }),
    thumbnail_url: thumbnailUrl,
    ...(submission.hackatimeSourceProjects.length > 0
      ? {
          hackatime_projects: submission.hackatimeSourceProjects.slice(
            0,
            ARI_MAX_HACKATIME_PROJECTS,
          ),
        }
      : {}),
    evidence:
      journals.length > 0 ? ARI_EVIDENCE_WITH_JOURNALS : ARI_EVIDENCE_BASE,
    ...(journals.length > 0 ? { journals } : {}),
    shipped_at: submission.createdAt,
    meta: {
      ...(submission.projectId ? { project_id: submission.projectId } : {}),
      ...(submission.noteForReviewer
        ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
        : {}),
      ...(project.aiDeclaration
        ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
        : {}),
      ...(zineUrl ? { zine_url: zineUrl } : {}),
      ...(journalNote ? { journals_note: journalNote } : {}),
      ...(reshipNote ? { reship_note: reshipNote.slice(0, 500) } : {}),
      ...(countedFromDates ? { hackatime_counted_from: countedFromDates } : {}),
      ...(projectTrackIsHardware(project.track) && project.journalUrl
        ? { journal_url: project.journalUrl }
        : {}),
      ...(omittedHackatimeProjects > 0
        ? {
            hackatime_projects_omitted: `${omittedHackatimeProjects} linked Hackatime projects were not sent because review accepts at most ${ARI_MAX_HACKATIME_PROJECTS} per project.`,
          }
        : {}),
      ...(submission.hackatimeWaived
        ? {
            hours_note:
              "Hardware shipped without Hackatime. The maker's program time is the hours they reported on Embassy from their journal; approve or deflate it against the journal entry and the repo.",
          }
        : {}),
      ...(project && project._count && project._count.members > 1
        ? {
            team_project: true,
            team_size: project._count.members,
            team_note:
              team.collaborators.length > 0
                ? "The whole team ships together. Teammates are listed as collaborators; approve hours for each person from their own work."
                : "This ship is part of a collaborative project; the teammates are not on this ship.",
          }
        : {}),
    },
    ...(reshipNote
      ? {
          is_update: true,
          update_message: (update ? `${updateMessage}\n\n${reshipNote}` : reshipNote).slice(0, 500),
        }
      : update
        ? { is_update: true, update_message: updateMessage }
        : {}),
  };
  return { ok: true as const, payload };
}

export type AriPayload = Extract<
  Awaited<ReturnType<typeof buildAriPayload>>,
  { ok: true }
>["payload"];

export async function sendSubmissionToReview(
  submissionId: string,
): Promise<AriSendResult> {
  const target = platformForNewShip();
  const client = target ? clientForPlatform(target) : null;
  if (!target || !client)
    return { ok: false, error: "Review is not configured." };
  const label = platformLabel(target);

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: ariSubmissionInclude,
  });
  if (!submission) return { ok: false, error: "Submission not found." };
  if (submission.teamLeadSubmissionId) {
    return sendSubmissionToReview(submission.teamLeadSubmissionId);
  }

  // a ship with no hackatime is reviewed on embassy, so it never reaches the platform
  if (
    isJournalReviewEnabled() &&
    (await prisma.submission.count({
      where: { id: submission.id, ...journalReviewScope },
    })) > 0
  ) {
    return { ok: true, ariId: null, journalReview: true };
  }

  if (submission.project?.flaggedAt) {
    return {
      ok: false,
      error:
        "Held for admin review. This project is flagged and has not been forwarded.",
    };
  }

  const held = platformHolding(submission);
  const heldLabel = platformLabel(held ?? target);
  const isUpdate = Boolean(submission.ariSubmissionId);
  const decided =
    submission.ariPhase != null && !PENDING_PHASES.has(submission.ariPhase);
  if (
    isUpdate &&
    decided &&
    submission.ariPhase !== "withdrawn" &&
    submission.ariPhase !== "reverted"
  ) {
    return {
      ok: false,
      error: `${heldLabel} has already finished reviewing this project.`,
    };
  }
  if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) {
    return { ok: false, error: "This submission is no longer pending." };
  }

  // an open review that still lives in the old platform is closed there and restarted here
  const moving = isUpdate && held !== null && held !== target;
  let update = isUpdate && !moving;
  if (update) {
    let gone = false;
    try {
      const live = await client.ships.status({ external_id: submission.id });
      if (live.phase === "withdrawn" || live.phase === "reverted") gone = true;
    } catch (e) {
      if (
        e instanceof AriApiError &&
        (e.code === "not_found" || e.code === "not_queued")
      )
        gone = true;
    }
    if (gone) {
      await clearHeldShip(submission.id);
      update = false;
    }
  }

  const owned = {
    id: submission.id,
    status: "SUBMITTED" as const,
    ...(update ? {} : { ariSubmissionId: null }),
  };

  const fail = async (error: string): Promise<AriSendResult> => {
    await prisma.submission.updateMany({
      where: owned,
      data: { ariSendError: error },
    });
    return { ok: false, error };
  };

  const built = await buildAriPayload(submission, update);
  if (!built.ok) return fail(built.error);
  const payload = built.payload;

  if (update || moving) {
    try {
      await withdrawSubmissionFromReview(submission.id);
    } catch (e) {
      return fail(
        `${heldLabel} would not release its open review of the earlier version, so the update was not sent: ${describeSendFailure(e, held ?? target)}`,
      );
    }
    if (moving) await clearHeldShip(submission.id);
  }

  const record = (shipId: string, phase: string | null) =>
    prisma.submission.updateMany({
      where: owned,
      data: {
        ariSubmissionId: shipId,
        reviewPlatform: target,
        reviewSequence: null,
        ...(phase ? { ariPhase: phase } : {}),
        ariLastSyncAt: new Date(),
        ariSendError: null,
      },
    });

  try {
    let result: Awaited<ReturnType<typeof client.ships.create>>;
    try {
      result = await client.ships.create(payload);
    } catch (e) {
      if (!isJournalRejection(e)) throw e;
      const { journals: _omitted, ...rest } = payload;
      void _omitted;
      const accepted: AriPayload = {
        ...rest,
        evidence: ARI_EVIDENCE_BASE,
        meta: {
          ...rest.meta,
          journals_note: [
            rest.meta.journals_note,
            `Journals were removed from this ship after ${label} rejected them: ${describeSendFailure(e, target)}`,
          ]
            .filter((part): part is string => Boolean(part))
            .join(" "),
        },
      };
      result = await client.ships.create(accepted);
    }

    const created = await client.ships
      .status({ external_id: submission.id })
      .catch(() => null);
    await record(result.id, created?.phase ?? null);
    return {
      ok: true,
      ariId: result.id,
      updated: update,
      duplicate: result.status === "duplicate",
    };
  } catch (e) {
    if (e instanceof AriApiError && e.code === "already_queued") {
      try {
        const status = await client.ships.status({
          external_id: submission.id,
        });
        await record(status.id, status.phase);
        if (update) {
          return fail(
            `${label} is still holding the earlier version of this project, so the update was not sent. Try again in a moment.`,
          );
        }
        return { ok: true, ariId: status.id };
      } catch {
        return fail(
          `${label} already has this project but its status couldn't be read.`,
        );
      }
    }
    return fail(describeSendFailure(e, target));
  }
}

async function clearHeldShip(submissionId: string): Promise<void> {
  await prisma.submission.updateMany({
    where: { id: submissionId, status: "SUBMITTED" },
    data: {
      ariSubmissionId: null,
      reviewPlatform: null,
      reviewSequence: null,
      ariPhase: null,
      ariDecision: null,
      ariSendError: null,
      ariLastSyncAt: new Date(),
    },
  });
}

// goes to whichever platform holds the ship; one that is switched off has nothing to withdraw
export async function withdrawSubmissionFromReview(
  externalId: string,
): Promise<void> {
  const row = await prisma.submission.findUnique({
    where: { id: externalId },
    select: {
      reviewPlatform: true,
      ariSubmissionId: true,
      thesisSentAt: true,
      thesisRemovedAt: true,
    },
  });
  const platform = (row ? platformHolding(row) : null) ?? platformForNewShip();
  try {
    const client = platform ? clientForPlatform(platform) : null;
    if (!client) return;
    await client.ships.withdraw(externalId);
  } catch (e) {
    if (!(e instanceof AriApiError && e.code === "not_queued")) throw e;
  } finally {
    // a ship that lives in ari may still have the old shadow copy in thesis
    if (row?.thesisSentAt && !row.thesisRemovedAt && platform !== "thesis") {
      await removeLegacyThesisCopy(externalId);
    }
  }
}

async function removeLegacyThesisCopy(externalId: string): Promise<void> {
  const client = clientForPlatform("thesis");
  if (!client) return;
  try {
    await client.ships.withdraw(externalId);
  } catch (e) {
    if (!(e instanceof AriApiError && (e.code === "not_queued" || e.code === "not_found"))) {
      return;
    }
  }
  await prisma.submission.updateMany({
    where: { id: externalId },
    data: { thesisRemovedAt: new Date() },
  });
}
