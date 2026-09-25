// Server-only by convention: holds signing secrets. Never import from
// client components (verified: no "use client" module imports this file).
import { Ari, AriApiError } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

const isProduction = process.env.NODE_ENV === "production";

/** Ship phases a maker may still correct. Shared with the UI — see ari-phases.ts. */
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
      /** True when this corrected a ship Ari already held, rather than creating one. */
      updated?: boolean;
      /** True when Ari matched on external_id and kept the ship it already had. */
      duplicate?: boolean;
    }
  | { ok: false; error: string };

/** Shown to reviewers on a corrected ship, so a changed link is never silent. */
const UPDATE_MESSAGE =
  "Project details updated from Embassy: repository, demo and image links.";

const LAPSE_LINK_LIMIT = 50;
const LAPSE_FALLBACK_BASE = "https://lapse.hackclub.com/timelapse/";

/**
 * Reviewer-facing Lapse links, frozen onto journal entries at attach time.
 * Ari has no Lapse input field — only `justification.lapse_links`, which
 * reviewers fill in themselves — so these travel in `meta`: reviewers can open
 * the recordings, and meta is informational, never part of the time math.
 */
export function lapseLinksFromJournals(
  journals: ReadonlyArray<{ lapseEvidence: unknown }>,
): string[] {
  const links = new Set<string>();
  for (const entry of journals) {
    const evidence = entry?.lapseEvidence;
    if (!Array.isArray(evidence)) continue;
    for (const raw of evidence) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as { id?: unknown; playbackUrl?: unknown };
      const playback =
        typeof item.playbackUrl === "string" && item.playbackUrl.startsWith("http")
          ? item.playbackUrl
          : null;
      const id = typeof item.id === "string" && item.id.length > 0 ? item.id : null;
      const link = playback ?? (id ? `${LAPSE_FALLBACK_BASE}${id}` : null);
      if (!link) continue;
      links.add(link);
      if (links.size >= LAPSE_LINK_LIMIT) return [...links];
    }
  }
  return [...links];
}

export async function sendSubmissionToAri(
  submissionId: string,
): Promise<AriSendResult> {
  const client = getAriClient();
  if (!client) return { ok: false, error: "Ari is not configured." };

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      user: { select: { email: true, name: true, slackId: true, hackatimeUid: true } },
      project: {
        select: {
          title: true,
          description: true,
          githubUrl: true,
          demoUrl: true,
          hackatimeProject: true,
          thumbnailUrl: true,
          aiDeclaration: true,
          // Frozen Lapse evidence for reviewer links; never used for minutes.
          journalEntries: {
            orderBy: { entryDate: "asc" },
            take: 200,
            select: { lapseEvidence: true },
          },
        },
      },
    },
  });
  if (!submission) return { ok: false, error: "Submission not found." };

  // A ship Ari already holds can still be corrected, and it has to be: Ari
  // auto-rejects anything it cannot clone, so a private or mistyped repo URL
  // leaves the maker with a decision they can do nothing about. Ari's create is
  // idempotent on external_id — re-sending returns { status: "duplicate", id }
  // pointing at the same ship — so a correction lands in place instead of
  // creating a second submission.
  //
  // Guarded by phase: once a ship is reviewed, withdrawn or reverted the review
  // record is final, and letting a maker rewrite it would undermine the decision
  // Ari already made on it.
  const isUpdate = Boolean(submission.ariSubmissionId);
  const decided =
    submission.ariPhase != null &&
    !PENDING_PHASES.has(submission.ariPhase);
  if (isUpdate && decided) {
    return { ok: false, error: "Ari has already finished reviewing this project." };
  }
  if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) {
    return { ok: false, error: "This submission is no longer pending." };
  }

  // On a first send we only write rows we still own (ariSubmissionId: null), so
  // a concurrent send can't be clobbered. On an update we own the row already.
  const owned = {
    id: submission.id,
    status: "SUBMITTED" as const,
    ...(isUpdate ? {} : { ariSubmissionId: null }),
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
  // Ari's SDK requires a thumbnail_url. In non-production, submit with a
  // placeholder instead of blocking makers on artwork; production keeps
  // thumbnail mandatory.
  // resolvePublicImageUrl re-points a URL that was stored against an older
  // origin (e.g. localhost) at the current public base, so a ship can't reach
  // Ari with a thumbnail only the maker's own machine could load.
  const thumbnailUrl = resolvePublicImageUrl(project.thumbnailUrl) ??
    (isProduction ? null : "https://avatars.githubusercontent.com/u/0?v=4");
  if (!thumbnailUrl) {
    return fail("Add a thumbnail image before submitting.");
  }
  if (!submission.hackatimeSourceUid || !submission.hackatimeSourceProject || !submission.hackatimeSourceStartDate) {
    return fail("An admin must verify this legacy submission's original Hackatime source before sending.");
  }

  const programHours =
    submission.hackatimeHours && submission.hackatimeHours > 0
      ? Math.min(1000, Math.round(submission.hackatimeHours * 10) / 10)
      : undefined;

  const lapseLinks = lapseLinksFromJournals(project.journalEntries ?? []);

  try {
    const result = await client.ships.create({
      external_id: submission.id,
      title: submission.title,
      description: submission.description ?? project.description ?? submission.title,
      maker: {
        email: user.email,
        name: user.name ?? user.email,
        slack_id: user.slackId,
        hackatime_id: submission.hackatimeSourceUid,
        ...(programHours !== undefined ? { program_hours: programHours } : {}),
      },
      repo_url: project.githubUrl,
      demo_url: project.demoUrl,
      thumbnail_url: thumbnailUrl,
      hackatime_projects: [submission.hackatimeSourceProject],
      // Ari weighs evidence types explicitly; a repo is mandatory in our flow,
      // so commits always exist. 'devlog' stays off until the submission's
      // program_hours are derived from journaled claims — sending both today
      // would let a reviewer count the same time twice. Lapse links travel in
      // meta meanwhile, where they cannot affect minutes.
      evidence: ["commits"],
      shipped_at: submission.createdAt,
      meta: {
        embassy_user_id: submission.userId,
        ...(submission.noteForReviewer
          ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
          : {}),
        ...(project.aiDeclaration
          ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
          : {}),
        ...(lapseLinks.length > 0 ? { lapse_links: lapseLinks } : {}),
      },
      // Marks this as a correction of a ship Ari already has. Ari surfaces the
      // note to reviewers, so a changed link is visible rather than silent.
      ...(isUpdate
        ? { is_update: true, update_message: UPDATE_MESSAGE }
        : {}),
    });

    // A webhook may arrive before create returns. Never overwrite its phase.
    // The initial phase comes from Ari's own status read, not an assumption.
    // "duplicate" is a success: Ari matched on external_id and kept the ship it
    // already had, which is exactly what a correction should produce.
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
    return { ok: true, ariId: result.id, updated: isUpdate, duplicate: result.status === "duplicate" };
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
        return { ok: true, ariId: status.id };
      } catch {
        return fail("Ari already has this project but its status couldn't be read.");
      }
    }
    const message =
      e instanceof Error ? e.message.slice(0, 300) : "Couldn't send to Ari.";
    return fail(message);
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
