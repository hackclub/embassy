import { Ari, AriApiError } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import { buildAriJournals, skippedSummary } from "@/lib/ari-journals";
import { normalizeProjectTrack, type ProjectTrack } from "./project-track";

const ARI_JOURNAL_QUERY_WINDOW = 400;

const ARI_MAX_HACKATIME_PROJECTS = 50;

export {
  PROJECT_TRACKS,
  projectTrackIsHardware,
  normalizeProjectTrack,
  type ProjectTrack,
} from "./project-track";

type TrackShipFields = { track: ProjectTrack; demo_url?: string };

// Ari rejects a software ship with a 422 field demo_url when demo_url is
// missing, and only hardware ships may omit it. repo_url stays required for
// both tracks.
export function projectTrackShipFields(project: {
  track?: unknown;
  demoUrl?: string | null;
}): TrackShipFields {
  const track = normalizeProjectTrack(project.track);
  const demoUrl = project.demoUrl?.trim();
  return track === "hardware" ? { track } : { track, ...(demoUrl ? { demo_url: demoUrl } : {}) };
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
      ariId: string;
      updated?: boolean;
      duplicate?: boolean;
    }
  | { ok: false; error: string };

const UPDATE_MESSAGE =
  "Project details updated from Embassy: repository, demo and image links.";

const ARI_EVIDENCE_BASE = ["commits"] as const;

const ARI_EVIDENCE_WITH_JOURNALS = ["commits", "devlog"] as const;

function isJournalRejection(error: unknown): boolean {
  if (!(error instanceof AriApiError)) return false;
  if (error.status !== 422 && error.code !== "invalid_payload") return false;
  return typeof error.field === "string" && error.field.startsWith("journals");}

function describeSendFailure(error: unknown): string {
  if (error instanceof AriApiError) {
    const where = typeof error.field === "string" && error.field !== "" ? ` (${error.field})` : "";
    const hint = isJournalRejection(error)
      ? " Ari rejected the journal entries; the rest of the ship is valid, so it is being sent without them."
      : "";
    return `Ari rejected this ship: ${error.code}${where} (HTTP ${error.status}).${hint}`.slice(0, 300);
  }
  return error instanceof Error ? error.message.slice(0, 300) : "Couldn't send to Ari.";
}

export async function sendSubmissionToAri(
  submissionId: string,
): Promise<AriSendResult> {
  const client = getAriClient();
  if (!client) return { ok: false, error: "Ari is not configured." };

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      user: { select: { email: true, displayName: true, slackId: true, hackatimeUid: true } },
      project: {
        select: {
          title: true,
          description: true,
          githubUrl: true,
          demoUrl: true,
          hackatimeProjects: true,
          thumbnailUrl: true,
          aiDeclaration: true,
          flaggedAt: true,
          flaggedReason: true,
          unclaimedSeconds: true,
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
    },
  });
  if (!submission) return { ok: false, error: "Submission not found." };

  if (submission.project?.flaggedAt) {
    return {
      ok: false,
      error: "Held for admin review. This project is flagged and has not been forwarded.",
    };
  }

  const isUpdate = Boolean(submission.ariSubmissionId);
  const decided =
    submission.ariPhase != null &&
    !PENDING_PHASES.has(submission.ariPhase);
  if (isUpdate && decided && submission.ariPhase !== "withdrawn" && submission.ariPhase !== "reverted") {
    return { ok: false, error: "Ari has already finished reviewing this project." };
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
      if (e instanceof AriApiError && (e.code === "not_found" || e.code === "not_queued")) gone = true;
    }
    if (gone) {
      await prisma.submission.updateMany({
        where: { id: submission.id, status: "SUBMITTED" },
        data: { ariSubmissionId: null, ariPhase: null, ariDecision: null, ariSendError: null, ariLastSyncAt: new Date() },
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

  const { user, project } = submission;
  if (!user.email || !user.slackId) {
    return fail("Link your Slack account and email before submitting.");
  }
  if (!project?.githubUrl || !project?.demoUrl) {
    return fail("Add a code URL and demo URL before submitting.");
  }
  const thumbnailUrl = resolvePublicImageUrl(project.thumbnailUrl) ??
    (isProduction ? null : "https://avatars.githubusercontent.com/u/0?v=4");
  if (!thumbnailUrl) {
    return fail("Add a thumbnail image before submitting.");
  }
  if (!submission.hackatimeSourceUid || submission.hackatimeSourceProjects.length === 0 || !submission.hackatimeSourceStartDate) {
    return fail("An admin must verify this legacy submission's original Hackatime source before sending.");
  }

  const programHours =
    submission.hackatimeHours && submission.hackatimeHours > 0
      ? Math.min(1000, Math.round(submission.hackatimeHours * 100) / 100)
      : undefined;

  const journalResult = buildAriJournals(project.journalEntries ?? [], {
    projectId: submission.projectId ?? "",
    userId: submission.userId,
  });
  const journalNote = skippedSummary(journalResult);

  const journalMinutes = journalResult.journals.reduce((sum, journal) => sum + (journal.minutes ?? 0), 0);
  const programMinutes = programHours !== undefined ? Math.round(programHours * 60) : 0;
  const missingMinutes = programMinutes - journalMinutes;
  const unclaimedMinutes = Math.round((project.unclaimedSeconds ?? 0) / 60);
  if (missingMinutes > 0 && unclaimedMinutes > 0) {
    journalResult.journals.push({
      at: new Date(),
      minutes: Math.min(missingMinutes, unclaimedMinutes),
      text: "Time worked before this build log was linked. No entry was written for it, but it was tracked.",
      markdown: "Time worked before this build log was linked. No entry was written for it, but it was tracked.",
    });
  }

  // Ari settles hackatime + journals + lapse + program additively, so sending
  // the full snapshot as program_hours re-sends every journaled minute. Only
  // the remainder no journal owns goes out as program_hours; a fully
  // journaled ship sends none. Both sides are whole minutes from different
  // roundings (hours to 2 decimals, each journal to a whole minute), so a
  // 1-minute remainder is rounding noise, not real time.
  const sentJournalMinutes = journalResult.journals.reduce(
    (sum, journal) => sum + (journal.minutes ?? 0),
    0,
  );
  const remainderMinutes = programMinutes - sentJournalMinutes;
  const remainderHours =
    remainderMinutes > 1
      ? Math.min(1000, Math.round((remainderMinutes / 60) * 100) / 100)
      : undefined;

  const omittedHackatimeProjects =
    submission.hackatimeSourceProjects.length - ARI_MAX_HACKATIME_PROJECTS;

  const payload = {
    external_id: submission.id,
    title: submission.title,
    description: submission.description ?? project.description ?? submission.title,
    maker: {
      email: user.email,
      name: user.displayName ?? user.email,
      slack_id: user.slackId,
      hackatime_id: submission.hackatimeSourceUid,
      ...(remainderHours !== undefined ? { program_hours: remainderHours } : {}),
    },
    repo_url: project.githubUrl,
    // AriShipInput is a discriminated union on the track literal; the hardware
    // branch is the only one with an optional demo_url, so the runtime-narrowed
    // fields are cast to it. Ari re-validates track and demo_url server-side.
    ...(projectTrackShipFields(project) as { track: "hardware"; demo_url?: string }),
    thumbnail_url: thumbnailUrl,
    hackatime_projects: submission.hackatimeSourceProjects.slice(0, ARI_MAX_HACKATIME_PROJECTS),
    evidence: journalResult.journals.length > 0 ? ARI_EVIDENCE_WITH_JOURNALS : ARI_EVIDENCE_BASE,
    ...(journalResult.journals.length > 0 ? { journals: journalResult.journals } : {}),
    shipped_at: submission.createdAt,
    meta: {
      ...(submission.noteForReviewer
        ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
        : {}),
      ...(project.aiDeclaration
        ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
        : {}),
      ...(journalNote ? { journals_note: journalNote } : {}),
      ...(omittedHackatimeProjects > 0
        ? { hackatime_projects_omitted: `${omittedHackatimeProjects} linked Hackatime projects were not sent because Ari accepts at most ${ARI_MAX_HACKATIME_PROJECTS} per project.` }
        : {}),
    },
    ...(update ? { is_update: true, update_message: UPDATE_MESSAGE } : {}),
  };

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
    try {
      result = await client.ships.create(payload);
    } catch (e) {
      if (!isJournalRejection(e)) throw e;
      const { journals: _omitted, ...rest } = payload;
      void _omitted;
      result = await client.ships.create({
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
      });
    }

    const created = await client.ships.status({ external_id: submission.id }).catch(() => null);
    await prisma.submission.updateMany({
      where: owned,
      data: {
        ariSubmissionId: result.id,
        ...(created ? { ariPhase: created.phase } : {}),
        ariLastSyncAt: new Date(),
        ariSendError: null,
      },
    });
    return { ok: true, ariId: result.id, updated: update, duplicate: result.status === "duplicate" };
  } catch (e) {
    if (e instanceof AriApiError && e.code === "already_queued") {
      try {
        const status = await client.ships.status({ external_id: submission.id });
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
        return { ok: true, ariId: status.id };
      } catch {
        return fail("Ari already has this project but its status couldn't be read.");
      }
    }
    return fail(describeSendFailure(e));
  }
}

export async function withdrawSubmissionFromAri(
  externalId: string,
): Promise<void> {
  const client = getAriClient();
  if (!client) return;
  try {
    await client.ships.withdraw(externalId);
  } catch (e) {
    if (e instanceof AriApiError && e.code === "not_queued") return;
    throw e;
  }
}
