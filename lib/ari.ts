// one file because every ship, update and team send has to agree on the same ari contract
import { Ari, AriApiError } from "@hackclub/ari";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  isThesisEnabled,
  mirrorSubmissionToThesis,
  withdrawSubmissionFromThesis,
} from "@/lib/thesis";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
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

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

const isProduction = process.env.NODE_ENV === "production";

const PENDING_PHASES = ARI_PENDING_PHASES;

export function isAriEnabled(): boolean {
  return (
    flagOn(process.env.FEATURE_ARI) &&
    Boolean(process.env.ARI_PROGRAM_ID) &&
    Boolean(process.env.ARI_SIGNING_SECRET) &&
    Boolean(process.env.ARI_WEBHOOK_SECRET)
  );
}

let cachedClient: Ari | null = null;

export function getAriClient(): Ari | null {
  if (!isAriEnabled()) return null;
  if (!cachedClient) {
    cachedClient = new Ari({
      programId: process.env.ARI_PROGRAM_ID!,
      signingSecret: process.env.ARI_SIGNING_SECRET!,
    });
  }
  return cachedClient;
}

export type AriSendResult =
  | {
      ok: true;
      ariId: string | null;
      updated?: boolean;
      duplicate?: boolean;
      journalReview?: boolean;
    }
  | { ok: false; error: string };

const UPDATE_MESSAGE =
  "Project details updated from Embassy: repository, demo and image links.";

const ARI_EVIDENCE_BASE = ["commits"] as const;

const ARI_EVIDENCE_WITH_JOURNALS = ["commits", "devlog"] as const;

function isJournalRejection(error: unknown): boolean {
  if (!(error instanceof AriApiError)) return false;
  if (error.status !== 422 && error.code !== "invalid_payload") return false;
  return typeof error.field === "string" && error.field.startsWith("journals");
}

function describeSendFailure(error: unknown): string {
  if (error instanceof AriApiError) {
    const where =
      typeof error.field === "string" && error.field !== ""
        ? ` (${error.field})`
        : "";
    const hint = isJournalRejection(error)
      ? " Ari rejected the journal entries; the rest of the ship is valid, so it is being sent without them."
      : "";
    return `Ari rejected this ship: ${error.code}${where} (HTTP ${error.status}).${hint}`.slice(
      0,
      300,
    );
  }
  return error instanceof Error
    ? error.message.slice(0, 300)
    : "Couldn't send to Ari.";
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
          capturedSeconds: true,
        },
      },
    },
  },
} satisfies Prisma.SubmissionInclude;

type AriSubmission = Prisma.SubmissionGetPayload<{ include: typeof ariSubmissionInclude }>;

async function buildAriPayload(submission: AriSubmission, update: boolean) {
  const { user, project } = submission;
  const fail = (error: string) => ({ ok: false as const, error });
  if (!user.email || !user.slackId) {
    return fail("Link your Slack account and email before submitting.");
  }
  if (!project?.githubUrl) return fail("Add a code URL before submitting.");
  if (projectTrackIsHardware(project.track)) {
    // hardware shipped before journals were required still carries hackatime
    if (submission.hackatimeWaived && !journalSnapshotEntry(submission)) {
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

  const journalResult = buildAriJournals(project.journalEntries ?? [], {
    projectId: submission.projectId ?? "",
    userId: submission.userId,
  });
  const journalNote = skippedSummary(journalResult);
  const snapshotEntry = journalSnapshotEntry(submission);
  const ownerEmail = user.email;
  // ari rejects journals on a team ship unless each names its author; all are the owner's
  const journals = (
    snapshotEntry ? [...journalResult.journals, snapshotEntry] : journalResult.journals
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

  const reshipNote = reshipReviewerNote(submission);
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
      journals.length > 0
        ? ARI_EVIDENCE_WITH_JOURNALS
        : ARI_EVIDENCE_BASE,
    ...(journals.length > 0
      ? { journals }
      : {}),
    shipped_at: submission.createdAt,
    meta: {
      ...(submission.noteForReviewer
        ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
        : {}),
      ...(project.aiDeclaration
        ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
        : {}),
      ...(journalNote ? { journals_note: journalNote } : {}),
      ...(reshipNote ? { reship_note: reshipNote.slice(0, 500) } : {}),
      ...(projectTrackIsHardware(project.track) && project.journalUrl
        ? { journal_url: project.journalUrl }
        : {}),
      ...(omittedHackatimeProjects > 0
        ? {
            hackatime_projects_omitted: `${omittedHackatimeProjects} linked Hackatime projects were not sent because Ari accepts at most ${ARI_MAX_HACKATIME_PROJECTS} per project.`,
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
    ...(update
      ? { is_update: true, update_message: UPDATE_MESSAGE }
      : reshipNote
        ? { is_update: true, update_message: reshipNote.slice(0, 500) }
        : {}),
  };
  return { ok: true as const, payload };
}

export type AriPayload = Extract<
  Awaited<ReturnType<typeof buildAriPayload>>,
  { ok: true }
>["payload"];

export async function sendSubmissionToAri(
  submissionId: string,
): Promise<AriSendResult> {
  const client = getAriClient();
  if (!client) return { ok: false, error: "Ari is not configured." };

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: ariSubmissionInclude,
  });
  if (!submission) return { ok: false, error: "Submission not found." };
  if (submission.teamLeadSubmissionId) {
    return sendSubmissionToAri(submission.teamLeadSubmissionId);
  }

  // a ship with no hackatime is reviewed on embassy, so it never reaches ari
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
      error: "Ari has already finished reviewing this project.",
    };
  }
  if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) {
    return { ok: false, error: "This submission is no longer pending." };
  }

  let update = isUpdate;
  if (isUpdate) {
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
      await prisma.submission.updateMany({
        where: { id: submission.id, status: "SUBMITTED" },
        data: {
          ariSubmissionId: null,
          ariPhase: null,
          ariDecision: null,
          ariSendError: null,
          ariLastSyncAt: new Date(),
        },
      });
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

  if (update) {
    try {
      await withdrawSubmissionFromAri(submission.id);
    } catch (e) {
      return fail(
        `Ari would not release its open review of the earlier version, so the update was not sent: ${describeSendFailure(e)}`,
      );
    }
  }

  try {
    let result: Awaited<ReturnType<typeof client.ships.create>>;
    let accepted: AriPayload = payload;
    try {
      result = await client.ships.create(payload);
    } catch (e) {
      if (!isJournalRejection(e)) throw e;
      const { journals: _omitted, ...rest } = payload;
      void _omitted;
      accepted = {
        ...rest,
        evidence: ARI_EVIDENCE_BASE,
        meta: {
          ...rest.meta,
          journals_note: [
            rest.meta.journals_note,
            `Journals were removed from this ship after Ari rejected them: ${describeSendFailure(e)}`,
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
    await prisma.submission.updateMany({
      where: owned,
      data: {
        ariSubmissionId: result.id,
        ...(created ? { ariPhase: created.phase } : {}),
        ariLastSyncAt: new Date(),
        ariSendError: null,
      },
    });
    await mirrorSubmissionToThesis(submission.id, accepted);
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
        await prisma.submission.updateMany({
          where: owned,
          data: {
            ariSubmissionId: status.id,
            ariPhase: status.phase,
            ariLastSyncAt: new Date(),
            ariSendError: null,
          },
        });
        if (update) {
          return fail(
            "Ari is still holding the earlier version of this project, so the update was not sent. Try again in a moment.",
          );
        }
        await mirrorSubmissionToThesis(submission.id, payload);
        return { ok: true, ariId: status.id };
      } catch {
        return fail(
          "Ari already has this project but its status couldn't be read.",
        );
      }
    }
    return fail(describeSendFailure(e));
  }
}

// thesis is withdrawn even when ari refuses, so a ban never leaves a copy behind
export async function withdrawSubmissionFromAri(
  externalId: string,
): Promise<void> {
  try {
    const client = getAriClient();
    if (!client) return;
    try {
      await client.ships.withdraw(externalId);
    } catch (e) {
      if (e instanceof AriApiError && e.code === "not_queued") return;
      throw e;
    }
  } finally {
    await withdrawSubmissionFromThesis(externalId);
  }
}

// rebuilds the ari-shaped payload for a ship ari already holds and sends it to thesis only
export async function retryThesisMirror(submissionId: string): Promise<boolean> {
  if (!isThesisEnabled()) return false;
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: ariSubmissionInclude,
  });
  if (!submission || submission.teamLeadSubmissionId) return false;
  // same holds as sendSubmissionToAri: a flagged, banned or settled ship never goes back
  if (submission.project?.flaggedAt || submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) {
    return false;
  }
  if (
    isJournalReviewEnabled() &&
    (await prisma.submission.count({ where: { id: submission.id, ...journalReviewScope } })) > 0
  ) {
    return false;
  }
  if ((await prisma.user.count({ where: { id: submission.userId, bannedAt: { not: null } } })) > 0) {
    return false;
  }
  const built = await buildAriPayload(submission, false);
  if (!built.ok) return false;
  await mirrorSubmissionToThesis(submission.id, built.payload);
  return true;
}
