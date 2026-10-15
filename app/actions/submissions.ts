"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/org";
import logger from "@/lib/logger";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { readTrackedTime, getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import { submissionsOpen, SUBMISSIONS_CLOSED_MESSAGE } from "@/lib/submissions-open";
import { sweepUnclaimedSecondsInTx, unjournaledSeconds, UNJOURNALED_WARN_SECONDS } from "@/lib/journal-time";
import {
  assertSubmissionCanBeCreated,
  lockSubmissionUser,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";
import {
  isAriEnabled,
  sendSubmissionToAri,
} from "@/lib/ari";
import { findDoubleDip } from "@/lib/double-dip";
import { httpUrlSchema } from "@/lib/http-url";
import { captureSubmissionError } from "@/lib/sentry";
import {
  HACKATIME_MISSING_CODE,
  UNJOURNALED_TIME_CODE,
  archivedHackatimeError,
  missingHackatimeError,
  unjournaledTimeError,
} from "@/lib/submission-errors";

const submitSchema = z.object({
  projectId: z.string().min(1, "Choose a project to submit."),
  noteForReviewer: z
    .string()
    .trim()
    .max(2000, "Note to reviewer is too long (maximum 2000 characters)")
    .optional(),
  // Ship-time details, asked in the stub-tear dialog. Same strictness as the
  // project form: they land on the project the same way either way.
  description: z
    .string()
    .trim()
    .min(1, "Add a description before submitting.")
    .max(1000, "Description is too long (maximum 1000 characters)")
    .optional(),
  githubUrl: httpUrlSchema.optional(),
  demoUrl: httpUrlSchema.optional(),
  thumbnailUrl: httpUrlSchema.optional(),
  aiDeclaration: z
    .string()
    .trim()
    .max(1000, "AI declaration is too long (maximum 1000 characters)")
    .optional(),
  confirmUnjournaled: z.string().optional(),
});

export type SubmitFormState =
  | {
      error?: string;
      ok?: string;
      code?: string;
      journaledSeconds?: number;
      unjournaledSeconds?: number;
    }
  | undefined;

class UnjournaledTimeRefusal extends SubmissionAccountingError {
  code = UNJOURNALED_TIME_CODE;
  journaledSeconds: number;
  unjournaledSeconds: number;
  constructor(journaledSeconds: number, unjournaledSeconds: number) {
    super(unjournaledTimeError(journaledSeconds, unjournaledSeconds).error);
    this.journaledSeconds = journaledSeconds;
    this.unjournaledSeconds = unjournaledSeconds;
  }
}

const SIGNIN_URL = "/api/auth/signin?callbackUrl=/me";

function reportSubmitFailure(
  message: string,
  ctx: { userId: string; projectId?: string; code?: string },
  level: "warning" | "error" = "warning",
): { error: string; code?: string } {
  logger.warn(
    {
      userId: ctx.userId,
      projectId: ctx.projectId,
      code: ctx.code,
      submitError: message,
    },
    "submission rejected",
  );
  captureSubmissionError(message, ctx, level);
  return ctx.code ? { error: message, code: ctx.code } : { error: message };
}

export async function submitProjectAction(
  _prev: SubmitFormState,
  formData: FormData,
): Promise<SubmitFormState> {
  const user = await getCurrentUser();
  if (!user) redirect(SIGNIN_URL);

  if (!submissionsOpen())
    return reportSubmitFailure(SUBMISSIONS_CLOSED_MESSAGE, { userId: user.id });

  const submitQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.submit);
  if (!submitQuota.allowed)
    return reportSubmitFailure("Too many attempts. Try again later.", {
      userId: user.id,
    });

  const parsed = submitSchema.safeParse({
    projectId: formData.get("projectId"),
    noteForReviewer: (formData.get("noteForReviewer") as string) || undefined,
    description: (formData.get("description") as string) || undefined,
    githubUrl: (formData.get("githubUrl") as string) || undefined,
    demoUrl: (formData.get("demoUrl") as string) || undefined,
    thumbnailUrl: (formData.get("thumbnailUrl") as string) || undefined,
    aiDeclaration: (formData.get("aiDeclaration") as string) || undefined,
    confirmUnjournaled: (formData.get("confirmUnjournaled") as string) || undefined,
  });
  if (!parsed.success) {
    return reportSubmitFailure(
      parsed.error.issues[0]?.message ?? "Check your details.",
      { userId: user.id },
    );
  }

  // Ship-time answers are saved first, so the completeness check below sees the
  // project as it will actually be submitted.
  const shipUpdates: Prisma.ProjectUpdateInput = {};
  if (parsed.data.description) shipUpdates.description = parsed.data.description;
  if (parsed.data.githubUrl) shipUpdates.githubUrl = parsed.data.githubUrl;
  if (parsed.data.demoUrl) shipUpdates.demoUrl = parsed.data.demoUrl;
  if (parsed.data.thumbnailUrl) shipUpdates.thumbnailUrl = parsed.data.thumbnailUrl;
  if (parsed.data.aiDeclaration) shipUpdates.aiDeclaration = parsed.data.aiDeclaration;
  if (Object.keys(shipUpdates).length > 0) {
    await prisma.project.updateMany({
      where: { id: parsed.data.projectId, userId: user.id },
      data: shipUpdates,
    });
  }

  const project = await prisma.project.findFirst({
    where: { id: parsed.data.projectId, userId: user.id },
    select: {
      id: true,
      title: true,
      description: true,
      githubUrl: true,
      demoUrl: true,
      hackatimeProjects: true,
      thumbnailUrl: true,
    },
  });
  if (!project)
    return reportSubmitFailure("Project not found.", {
      userId: user.id,
      projectId: parsed.data.projectId,
    });

  const ariOn = isAriEnabled();
  const isProduction = process.env.NODE_ENV === "production";

  const missing = [
    project.description ? null : "a description",
    project.githubUrl ? null : "a code (GitHub) URL",
    project.demoUrl ? null : "a demo URL",
    project.hackatimeProjects.length > 0 ? null : "the Hackatime project link",
    ariOn && isProduction && !project.thumbnailUrl ? "a thumbnail image" : null,
  ].filter(Boolean);
  if (missing.length > 0) {
    return reportSubmitFailure(`Add ${missing.join(", ")} before submitting.`, {
      userId: user.id,
      projectId: project.id,
    });
  }

  if (ariOn) {
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { email: true, slackId: true },
    });
    const identityMissing = [
      dbUser?.email ? null : "your email",
      dbUser?.slackId ? null : "your linked Slack account",
    ].filter(Boolean);
    if (identityMissing.length > 0) {
      return reportSubmitFailure(
        `Add ${identityMissing.join(" and ")} to your profile before submitting.`,
        { userId: user.id, projectId: project.id },
      );
    }
  }

  // No remote I/O inside locks.
  const linked = await getLinkedAccount(user.id);
  if (!linked)
    return reportSubmitFailure("Link your Hackatime account before submitting.", {
      userId: user.id,
      projectId: project.id,
    });
  const sourceProjects = [...new Set(project.hackatimeProjects.filter(Boolean))].sort();
  const read = await readTrackedTime(linked.accessToken, sourceProjects, YSWS_START_DATE);
  if (read.kind === "expired") {
    return reportSubmitFailure(
      "Your Hackatime link has expired. Re-link Hackatime, then submit again.",
      { userId: user.id, projectId: project.id, code: "hackatime-expired" },
    );
  }
  if (read.kind === "unavailable") {
    return reportSubmitFailure(
      "Couldn't reach Hackatime to verify your hours. Try again later.",
      { userId: user.id, projectId: project.id, code: "hackatime-unavailable" },
    );
  }
  // A name that isn't on the account used to read as zero time and pass this
  // check, which submitted a project claiming hours nobody had tracked.
  // Archived names are refused with their own message: the maker doesn't need
  // a new name, they need to unarchive the one they have.
  if (read.archived.length > 0) {
    const built = archivedHackatimeError(read.archived);
    return reportSubmitFailure(built.error, {
      userId: user.id,
      projectId: project.id,
      code: built.code,
    });
  }
  if (read.missing.length > 0) {
    const built = missingHackatimeError(read.missing);
    return reportSubmitFailure(built.error, {
      userId: user.id,
      projectId: project.id,
      code: HACKATIME_MISSING_CODE,
    });
  }
  // Double-dip check: approved in another YSWS programme? Recorded for admins,
  // never used to block: a feed outage or false positive must not stop a
  // legitimate submission.
  const doubleDip = await findDoubleDip({
    codeUrl: project.githubUrl,
    demoUrl: project.demoUrl,
  });
  const [dip] = doubleDip;
  await prisma.project.update({
    where: { id: project.id },
    data: {
      doubleDipYsws: dip?.ysws ?? null,
      doubleDipMatchedOn: dip?.matchedOn ?? null,
      doubleDipCheckedAt: new Date(),
    },
  });

  const source = {
    hackatimeSourceUid: linked.hackatimeUid,
    hackatimeSourceProjects: sourceProjects,
    hackatimeSourceStartDate: YSWS_START_DATE,
  };

  let submission;
  try {
    submission = await prisma.$transaction(async (tx) => {
      await lockSubmissionUser(tx, user.id);
      // Lock before revalidating, so the source can't change underneath it.
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${project.id} FOR UPDATE`;
      const current = await tx.project.findFirst({ where: { id: project.id, userId: user.id } });
      const currentUser = await tx.user.findUnique({ where: { id: user.id } });
      const currentProjects = [...new Set(current?.hackatimeProjects.filter(Boolean) ?? [])].sort();
      if (
        !current ||
        currentProjects.length !== sourceProjects.length ||
        currentProjects.some((n, i) => n !== sourceProjects[i]) ||
        currentUser?.hackatimeUid !== linked.hackatimeUid
      ) {
        throw new SubmissionAccountingError("Your project or Hackatime link changed. Refresh and submit again.");
      }
      if (!current.description || !current.githubUrl || !current.demoUrl ||
          (ariOn && isProduction && !current.thumbnailUrl) ||
          (!currentUser?.email || !currentUser?.slackId)) {
        throw new SubmissionAccountingError("Complete your project and profile before submitting.");
      }
      await assertSubmissionCanBeCreated(tx, user.id, current.id, source);
      const membership = await tx.orgMember.findFirst({ where: { userId: user.id }, orderBy: { id: "asc" } });
      const reread = await readTrackedTime(linked.accessToken, currentProjects, YSWS_START_DATE);
      if (reread.kind !== "ok") {
        throw new SubmissionAccountingError(
          reread.kind === "expired"
            ? "Your Hackatime link has expired. Re-link Hackatime, then submit again."
            : "Couldn't verify your Hackatime hours right now. Try again in a moment — nothing was submitted.",
        );
      }
      const rereadTotal = [...reread.seconds.values()].reduce((sum, n) => sum + n, 0);
      const claimed = await tx.journalEntry.aggregate({
        where: { userId: user.id, projectId: current.id, capturedSeconds: { not: null } },
        _sum: { capturedSeconds: true },
      });
      const claimedSeconds = claimed._sum.capturedSeconds ?? 0;
      const unjournaled = unjournaledSeconds(rereadTotal, claimedSeconds);
      if (parsed.data.confirmUnjournaled !== "yes" && unjournaled >= UNJOURNALED_WARN_SECONDS) {
        throw new UnjournaledTimeRefusal(claimedSeconds, unjournaled);
      }
      await sweepUnclaimedSecondsInTx(tx, user.id, current.id, rereadTotal);
      return tx.submission.create({ data: {
        userId: user.id,
        orgId: membership?.orgId ?? null,
        projectId: current.id,
        title: current.title,
        description: current.description,
        url: current.githubUrl ?? current.demoUrl,
        noteForReviewer: parsed.data.noteForReviewer,
        hackatimeHours: Math.round((claimedSeconds / 3600) * 100) / 100,
        ...source,
      } });
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    if (error instanceof UnjournaledTimeRefusal) {
      return {
        error: error.message,
        code: error.code,
        journaledSeconds: error.journaledSeconds,
        unjournaledSeconds: error.unjournaledSeconds,
      };
    }
    const message =
      error instanceof SubmissionAccountingError
        ? error.message
        : "Couldn't save your submission. Try again.";
    return reportSubmitFailure(
      message,
      { userId: user.id, projectId: project.id },
      error instanceof SubmissionAccountingError ? "warning" : "error",
    );
  }

  if (ariOn) {
    // A flagged project is recorded but not forwarded to Ari until an admin
    // clears the flag. Re-checked here so a flag raised after submit also
    // stops the retry path.
    const held = submission.projectId
      ? await prisma.project.findUnique({
          where: { id: submission.projectId },
          select: { flaggedAt: true },
        })
      : null;
    if (held?.flaggedAt) {
      revalidatePath("/me");
      return {
        ok: "Submitted and queued. An admin is reviewing this project, so it hasn't been forwarded for review yet.",
      };
    }
    const sent = await sendSubmissionToAri(submission.id);
    if (!sent.ok) {
      // The submission row exists and is intact, so the maker has lost nothing
      // and the retry button on their card will pick this up. `sent.error` is an
      // upstream string (an Ari API error, or one of our own internal phrases).
      // It goes to the log for whoever is on call, never into maker-facing copy.
      logger.warn(
        { submissionId: submission.id, projectId: submission.projectId, ariError: sent.error },
        "submission saved but not forwarded to Ari",
      );
      captureSubmissionError("submission saved but not forwarded to Ari", {
        userId: user.id,
        projectId: submission.projectId ?? undefined,
        code: "ari-forward",
      });
      revalidatePath("/me");
      revalidatePath("/me/leaderboard");
      return {
        error: "Saved, but it hasn't gone out for review yet. Nothing is lost. Try again from the message envelope at the top of this page in a moment.",
      };
    }
  }

  revalidatePath("/me");
  revalidatePath("/me/leaderboard");
  return {
    ok: ariOn
      ? "Submitted. Your project is out for review."
      : "Submitted. Your project is now in the gallery.",
  };
}

export async function retryAriSendAction(
  _prev: SubmitFormState,
  formData: FormData,
): Promise<SubmitFormState> {
  const user = await getCurrentUser();
  if (!user) redirect(SIGNIN_URL);
  if (!isAriEnabled())
    return reportSubmitFailure("Ari review is not enabled.", { userId: user.id });

  const retryQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.submit);
  if (!retryQuota.allowed)
    return reportSubmitFailure("Too many attempts. Try again later.", {
      userId: user.id,
    });

  const projectId = String(formData.get("projectId") ?? "");
  if (!projectId)
    return reportSubmitFailure("Missing project.", { userId: user.id });

  const submission = await prisma.submission.findFirst({
    where: { projectId, userId: user.id, status: "SUBMITTED" },
    select: { id: true },
  });
  if (!submission)
    return reportSubmitFailure("No pending submission found.", {
      userId: user.id,
      projectId,
    });

  const sent = await sendSubmissionToAri(submission.id);
  revalidatePath("/me");
  if (!sent.ok) {
    // Same split as submit: the reason is for the log, not for the maker.
    logger.warn(
      { submissionId: submission.id, projectId, ariError: sent.error },
      "ari resend failed",
    );
    captureSubmissionError("ari resend failed", {
      userId: user.id,
      projectId,
      code: "ari-retry",
    });
    return { error: "Still couldn't send that one. Nothing is lost. Try again in a moment." };
  }
  return sent.updated
    ? { ok: "Sent your updated details to Ari." }
    : { ok: "Sent to Ari. Review is underway." };
}
