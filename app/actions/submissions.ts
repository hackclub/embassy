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
import { sweepUnclaimedSeconds } from "@/lib/journal-time";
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

const submitSchema = z.object({
  projectId: z.string().min(1, "Choose a project to submit."),
  noteForReviewer: z
    .string()
    .trim()
    .max(2000, "Note to reviewer is too long (maximum 2000 characters)")
    .optional(),
  // Ship-time details, asked in the stub-tear dialog. Same strictness as the
  // project form: they land on the project the same way either way.
  demoUrl: httpUrlSchema.optional(),
  thumbnailUrl: httpUrlSchema.optional(),
  aiDeclaration: z
    .string()
    .trim()
    .max(1000, "AI declaration is too long (maximum 1000 characters)")
    .optional(),
});

export type SubmitFormState = { error?: string; ok?: string } | undefined;

const SIGNIN_URL = "/api/auth/signin?callbackUrl=/me";

export async function submitProjectAction(
  _prev: SubmitFormState,
  formData: FormData,
): Promise<SubmitFormState> {
  const user = await getCurrentUser();
  if (!user) redirect(SIGNIN_URL);

  if (!submissionsOpen()) return { error: SUBMISSIONS_CLOSED_MESSAGE };

  const submitQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.submit);
  if (!submitQuota.allowed) return { error: "Too many attempts. Try again later." };

  const parsed = submitSchema.safeParse({
    projectId: formData.get("projectId"),
    noteForReviewer: (formData.get("noteForReviewer") as string) || undefined,
    demoUrl: (formData.get("demoUrl") as string) || undefined,
    thumbnailUrl: (formData.get("thumbnailUrl") as string) || undefined,
    aiDeclaration: (formData.get("aiDeclaration") as string) || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  }

  // Ship-time answers are saved first, so the completeness check below sees the
  // project as it will actually be submitted.
  const shipUpdates: Prisma.ProjectUpdateInput = {};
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
  if (!project) return { error: "Project not found." };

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
    return {
      error: `Add ${missing.join(", ")} before submitting.`,
    };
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
      return {
        error: `Add ${identityMissing.join(" and ")} to your profile before submitting.`,
      };
    }
  }

  // No remote I/O inside locks.
  const linked = await getLinkedAccount(user.id);
  if (!linked) return { error: "Link your Hackatime account before submitting." };
  const sourceProjects = [...new Set(project.hackatimeProjects.filter(Boolean))].sort();
  const read = await readTrackedTime(linked.accessToken, sourceProjects, YSWS_START_DATE);
  if (read.kind === "expired") {
    return { error: "Your Hackatime link has expired. Re-link Hackatime, then submit again." };
  }
  if (read.kind === "unavailable") {
    return { error: "Couldn't reach Hackatime to verify your hours. Try again later." };
  }
  // A name that isn't on the account used to read as zero time and pass this
  // check, which submitted a project claiming hours nobody had tracked.
  if (read.missing.length > 0) {
    return {
      error: `${read.missing.join(", ")} isn't on your Hackatime account. Fix the linked project name, then submit again.`,
    };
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
      // Hours register through journals only. The Hackatime fetch above proves
      // the link and the projects are real; the time itself is the sum of what
      // each journal actually captured, so unjournaled elapsed time never
      // inflates the count.
      // Sweep before reading, so the figure recorded here is everything the
      // project has earned rather than whatever a journal happened to catch.
      await sweepUnclaimedSeconds(user.id, current.id);
      const swept = await tx.project.findUnique({
        where: { id: current.id },
        select: { unclaimedSeconds: true },
      });
      const claimed = await tx.journalEntry.aggregate({
        where: { userId: user.id, projectId: current.id, capturedSeconds: { not: null } },
        _sum: { capturedSeconds: true },
      });
      const journaledSeconds =
        (claimed._sum.capturedSeconds ?? 0) + (swept?.unclaimedSeconds ?? 0);
      return tx.submission.create({ data: {
        userId: user.id,
        orgId: membership?.orgId ?? null,
        projectId: current.id,
        title: current.title,
        description: current.description,
        url: current.githubUrl ?? current.demoUrl,
        noteForReviewer: parsed.data.noteForReviewer,
        hackatimeHours: Math.round((journaledSeconds / 3600) * 100) / 100,
        ...source,
      } });
    }, { isolationLevel: "ReadCommitted" });
  } catch (error) {
    return { error: error instanceof SubmissionAccountingError ? error.message : "Couldn't save your submission. Try again." };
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
  if (!isAriEnabled()) return { error: "Ari review is not enabled." };

  const retryQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.submit);
  if (!retryQuota.allowed) return { error: "Too many attempts. Try again later." };

  const projectId = String(formData.get("projectId") ?? "");
  if (!projectId) return { error: "Missing project." };

  const submission = await prisma.submission.findFirst({
    where: { projectId, userId: user.id, status: "SUBMITTED" },
    select: { id: true },
  });
  if (!submission) return { error: "No pending submission found." };

  const sent = await sendSubmissionToAri(submission.id);
  revalidatePath("/me");
  if (!sent.ok) {
    // Same split as submit: the reason is for the log, not for the maker.
    logger.warn(
      { submissionId: submission.id, projectId, ariError: sent.error },
      "ari resend failed",
    );
    return { error: "Still couldn't send that one. Nothing is lost. Try again in a moment." };
  }
  return sent.updated
    ? { ok: "Sent your updated details to Ari." }
    : { ok: "Sent to Ari. Review is underway." };
}
