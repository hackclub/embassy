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
import {
  submissionsOpen,
  SUBMISSIONS_CLOSED_MESSAGE,
} from "@/lib/submissions-open";
import { sweepUnclaimedSecondsInTx } from "@/lib/journal-time";
import { withDbRetry } from "@/lib/db-retry";
import {
  assertSubmissionCanBeCreated,
  lockSubmissionUser,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";
import {
  assertRosterShippingReady,
  ProjectMembershipError,
  shipperHackatimeProjects,
} from "@/lib/membership";
import { isAriEnabled, sendSubmissionToAri } from "@/lib/ari";
import { findDoubleDip } from "@/lib/double-dip";
import { httpUrlSchema } from "@/lib/http-url";
import { captureSubmissionError } from "@/lib/sentry";
import {
  HACKATIME_MISSING_CODE,
  archivedHackatimeError,
  missingHackatimeError,
} from "@/lib/submission-errors";

const submitSchema = z.object({
  projectId: z.string().min(1, "Choose a project to submit."),
  noteForReviewer: z
    .string()
    .trim()
    .max(2000, "Note to reviewer is too long (maximum 2000 characters)")
    .optional(),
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
});

export type SubmitFormState =
  | {
      error?: string;
      ok?: string;
      code?: string;
    }
  | undefined;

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
  if (level === "error") captureSubmissionError(message, ctx, level);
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

  const parsed = submitSchema.safeParse({
    projectId: formData.get("projectId"),
    noteForReviewer: (formData.get("noteForReviewer") as string) || undefined,
    description: (formData.get("description") as string) || undefined,
    githubUrl: (formData.get("githubUrl") as string) || undefined,
    demoUrl: (formData.get("demoUrl") as string) || undefined,
    thumbnailUrl: (formData.get("thumbnailUrl") as string) || undefined,
    aiDeclaration: (formData.get("aiDeclaration") as string) || undefined,
  });
  if (!parsed.success) {
    return reportSubmitFailure(
      parsed.error.issues[0]?.message ?? "Check your details.",
      { userId: user.id },
    );
  }

  const shipUpdates: Prisma.ProjectUpdateInput = {};
  if (parsed.data.description)
    shipUpdates.description = parsed.data.description;
  if (parsed.data.githubUrl) shipUpdates.githubUrl = parsed.data.githubUrl;
  if (parsed.data.demoUrl) shipUpdates.demoUrl = parsed.data.demoUrl;
  if (parsed.data.thumbnailUrl)
    shipUpdates.thumbnailUrl = parsed.data.thumbnailUrl;
  if (parsed.data.aiDeclaration)
    shipUpdates.aiDeclaration = parsed.data.aiDeclaration;
  if (Object.keys(shipUpdates).length > 0) {
    await prisma.project.updateMany({
      where: {
        id: parsed.data.projectId,
        members: { some: { userId: user.id } },
      },
      data: shipUpdates,
    });
  }

  const project = await prisma.project.findFirst({
    where: {
      id: parsed.data.projectId,
      members: { some: { userId: user.id } },
    },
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

  const shipperProjects = await shipperHackatimeProjects(prisma, project, user.id);

  const ariOn = isAriEnabled();
  const isProduction = process.env.NODE_ENV === "production";

  const missing = [
    project.description ? null : "a description",
    project.githubUrl ? null : "a code (GitHub) URL",
    project.demoUrl ? null : "a demo URL",
    shipperProjects.length > 0 ? null : "your Hackatime project link",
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

  const linked = await getLinkedAccount(user.id);
  if (!linked)
    return reportSubmitFailure(
      "Link your Hackatime account before submitting.",
      {
        userId: user.id,
        projectId: project.id,
      },
    );
  const sourceProjects = shipperProjects;
  const read = await readTrackedTime(
    linked.accessToken,
    sourceProjects,
    YSWS_START_DATE,
  );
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

  // Reuse the tracked-time read already validated above instead of making a
  // second Hackatime HTTP call inside the database transaction. Holding a
  // transaction open during a network request causes timeouts, connection
  // pool exhaustion, and deadlocks — all of which surface as a generic
  // "Couldn't save your submission" error.
  const rereadTotal = [...read.seconds.values()].reduce((sum, n) => sum + n, 0);

  // Wraps each transaction step so a database failure tells us exactly which
  // operation failed instead of hiding behind a generic message.
  async function withOp<T>(name: string, op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (error) {
      if (error instanceof Error) {
        (error as { op?: string }).op = name;
      }
      throw error;
    }
  }

  // prisma error codes that map to user-facing messages
  const prismaErrorMessages: Record<string, string> = {
    P2002: "A submission for this project already exists.",
    P2011: "A required field is missing. Please complete your project and profile.",
    P2021: "The submissions table is not available yet. Try again in a moment.",
    P2023: "This project or user could not be found. Refresh and try again.",
    P2034: "Invalid submission status. Refresh and try again.",
  };

  function prismaErrorMessage(code: string | undefined): string | undefined {
    if (!code || typeof code !== "string") return undefined;
    return prismaErrorMessages[code];
  }

  let submission;
  try {
    submission = await withDbRetry(async () => {
      return await prisma.$transaction(
        async (tx) => {
          await withOp("lockUser", () => lockSubmissionUser(tx, user.id));
          await withOp("lockProject", () =>
            tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${project.id} FOR UPDATE`,
          );
          const current = await withOp("findProject", () =>
            tx.project.findFirst({
              where: {
                id: project.id,
                members: { some: { userId: user.id } },
              },
            }),
          );
          const currentUser = await withOp("findUser", () =>
            tx.user.findUnique({ where: { id: user.id } }),
          );
          const currentProjects = current
            ? await withOp("findShipperProjects", () =>
                shipperHackatimeProjects(tx, current, user.id),
              )
            : [];
          if (
            !current ||
            currentProjects.length !== sourceProjects.length ||
            currentProjects.some((n, i) => n !== sourceProjects[i]) ||
            currentUser?.hackatimeUid !== linked.hackatimeUid
          ) {
            throw new SubmissionAccountingError(
              "Your project or Hackatime link changed. Refresh and submit again.",
            );
          }
          if (
            !current.description ||
            !current.githubUrl ||
            !current.demoUrl ||
            (ariOn && isProduction && !current.thumbnailUrl) ||
            !currentUser?.email ||
            !currentUser?.slackId
          ) {
            throw new SubmissionAccountingError(
              "Complete your project and profile before submitting.",
            );
          }
          await withOp("assertRosterShippingReady", () =>
            assertRosterShippingReady(tx, current.id),
          );
          await withOp("assertSubmissionCanBeCreated", () =>
            assertSubmissionCanBeCreated(tx, user.id, current.id, source),
          );
          const membership = await withOp("findOrgMember", () =>
            tx.orgMember.findFirst({
              where: { userId: user.id },
              orderBy: { id: "asc" },
            }),
          );
          await withOp("sweepUnclaimedSeconds", () =>
            sweepUnclaimedSecondsInTx(tx, user.id, current.id, rereadTotal),
          );
          return await withOp("createSubmission", () =>
            tx.submission.create({
              data: {
                userId: user.id,
                orgId: membership?.orgId ?? null,
                projectId: current.id,
                title: current.title,
                description: current.description,
                url: current.githubUrl ?? current.demoUrl,
                noteForReviewer: parsed.data.noteForReviewer,
                hackatimeHours: Math.round((rereadTotal / 3600) * 100) / 100,
                ...source,
              },
            }),
          );
        },
        { isolationLevel: "ReadCommitted" },
      );
    });
  } catch (error) {
    const isKnown =
      error instanceof SubmissionAccountingError ||
      error instanceof ProjectMembershipError;
    const code = (error as { code?: unknown }).code;
    const op = (error as { op?: string }).op;
    const prismaMsg = prismaErrorMessage(code as string | undefined);
    const message = isKnown
      ? error.message
      : prismaMsg
        ? prismaMsg
        : `Couldn't save your submission. Try again. (${op ?? "unknown"})`;
    // Log the full error (code + op + stack) so database failures are diagnosable
    // instead of hidden behind a generic message.
    logger.error(
      {
        error: error instanceof Error ? error.message : String(error),
        code,
        op,
        stack: error instanceof Error ? error.stack : undefined,
      },
      "submission error caught",
    );
    return reportSubmitFailure(
      message,
      { userId: user.id, projectId: project.id, code: code as string },
      error instanceof SubmissionAccountingError ? "warning" : "error",
    );
  }

  if (ariOn) {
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
      logger.warn(
        {
          submissionId: submission.id,
          projectId: submission.projectId,
          ariError: sent.error,
        },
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
        error:
          "Saved, but it hasn't gone out for review yet. Nothing is lost. Try again from the message envelope at the top of this page in a moment.",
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
    return reportSubmitFailure("Ari review is not enabled.", {
      userId: user.id,
    });

  const retryQuota = await rateLimitIdentifier(
    `user:${user.id}`,
    RATE_LIMITS.submit,
  );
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
    logger.warn(
      { submissionId: submission.id, projectId, ariError: sent.error },
      "ari resend failed",
    );
    captureSubmissionError("ari resend failed", {
      userId: user.id,
      projectId,
      code: "ari-retry",
    });
    return {
      error:
        "Still couldn't send that one. Nothing is lost. Try again in a moment.",
    };
  }
  return sent.updated
    ? { ok: "Sent your updated details to Ari." }
    : { ok: "Sent to Ari. Review is underway." };
}
