// Server-only: holds signing secrets.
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

const UPDATE_MESSAGE =
  "Project details updated from Embassy: repository, demo and image links.";

const LAPSE_LINK_LIMIT = 50;
const LAPSE_FALLBACK_BASE = "https://lapse.hackclub.com/timelapse/";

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
          hackatimeProjects: true,
          thumbnailUrl: true,
          aiDeclaration: true,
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
      hackatime_projects: submission.hackatimeSourceProjects,
      evidence: ["commits"],
      shipped_at: submission.createdAt,
      meta: {
        ...(submission.noteForReviewer
          ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
          : {}),
        ...(project.aiDeclaration
          ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
          : {}),
        ...(lapseLinks.length > 0 ? { lapse_links: lapseLinks } : {}),
      },
      ...(update
        ? { is_update: true, update_message: UPDATE_MESSAGE }
        : {}),
    });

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
