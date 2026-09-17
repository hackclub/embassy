// Server-only by convention: holds signing secrets. Never import from
// client components (verified: no "use client" module imports this file).
import { Ari, AriApiError } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

const isProduction = process.env.NODE_ENV === "production";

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

export type AriSendResult = { ok: true; ariId: string } | { ok: false; error: string };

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
        },
      },
    },
  });
  if (!submission) return { ok: false, error: "Submission not found." };
  if (submission.ariSubmissionId) {
    return { ok: true, ariId: submission.ariSubmissionId };
  }
  if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) {
    return { ok: false, error: "This submission is no longer pending." };
  }

  const fail = async (error: string): Promise<AriSendResult> => {
    await prisma.submission.updateMany({
      where: { id: submission.id, status: "SUBMITTED", ariSubmissionId: null },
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
  const thumbnailUrl = project.thumbnailUrl ??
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
      meta: {
        embassy_user_id: submission.userId,
        ...(submission.noteForReviewer
          ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
          : {}),
        ...(project.aiDeclaration
          ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
          : {}),
      },
    });

    // A webhook may arrive before create returns. Never overwrite its phase.
    // The initial phase comes from Ari's own status read, not an assumption.
    const created = await client.ships.status({ external_id: submission.id }).catch(() => null);
    await prisma.submission.updateMany({
      where: { id: submission.id, status: "SUBMITTED", ariSubmissionId: null },
      data: {
        ariSubmissionId: result.id,
        ...(created ? { ariPhase: created.phase } : {}),
        ariLastSyncAt: new Date(),
        ariSendError: null,
      },
    });
    return { ok: true, ariId: result.id };
  } catch (e) {
    if (e instanceof AriApiError && e.code === "already_queued") {
      try {
        const status = await client.ships.status({ external_id: submission.id });
        await prisma.submission.updateMany({
          where: { id: submission.id, status: "SUBMITTED", ariSubmissionId: null },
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
