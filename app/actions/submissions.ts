"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Prisma, Submission } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getActiveUser } from "@/lib/active-user";
import logger from "@/lib/logger";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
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
  RosterMissingEvidenceError,
  withRosterNames,
} from "@/lib/membership";
import { projectTrackIsHardware } from "@/lib/project-track";
import { findRepoConflictMessage } from "@/lib/repoConflict";
import { hardwareJournalSeconds } from "@/lib/journal-lapse";
import { fetchJournal } from "@/lib/journal-fetch";
import { isGithubJournalUrl, journalUrlHint } from "@/lib/journal-url";
import {
  assertShipperReady,
  prepareShippers,
  teammateAlreadyCovered,
} from "@/lib/team-submission";
import { approvedShipsOf, newShipSeconds } from "@/lib/reshipWindow";
import { reviewedLinks } from "@/lib/shipLinks";
import { sendSubmissionToReview } from "@/lib/review";
import { enqueueShipShoutout } from "@/lib/shoutouts/enqueue";
import { isReviewEnabled } from "@/lib/review-platform";
import {
  permanentlyRejectedMessage,
  progressAttestationMissing,
  reshipBaselineHours,
  shortOfReshipProgress,
} from "@/lib/reship";
import { findDoubleDip } from "@/lib/double-dip";
import { hackatimeProjectList, readHackatimeProjects } from "@/lib/hackatimeClaims";
import {
  reshipSelection,
  selectionRefusal,
  type ReshipSelection,
} from "@/lib/reshipSelection";
import { applyHackatimeSelection } from "@/lib/reshipShip";
import { httpUrlSchema } from "@/lib/http-url";
import { captureSubmissionError } from "@/lib/sentry";
import {
  formText,
  invalidTextMessage,
  isInvalidTextEncodingError,
  stripNul,
} from "@/lib/strip-nul";

const journalMaxHours = 500;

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
  journalUrl: httpUrlSchema.optional(),
  journalHours: z.coerce
    .number({ message: "Enter your hours as a number, like 6 or 2.5." })
    .positive("Enter how many hours your journal covers.")
    .max(journalMaxHours, `That is more than ${journalMaxHours} hours. Check the number.`)
    .optional(),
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

function changedLink(link: string | undefined, current: string | null): string | null {
  return link && link !== current ? link : null;
}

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
  const user = await getActiveUser();
  if (!user) redirect(SIGNIN_URL);

  if (!submissionsOpen())
    return reportSubmitFailure(SUBMISSIONS_CLOSED_MESSAGE, { userId: user.id });

  const submitQuota = await rateLimitIdentifier(
    `user:${user.id}`,
    RATE_LIMITS.submit,
  );
  if (!submitQuota.allowed)
    return reportSubmitFailure("Too many attempts. Try again later.", {
      userId: user.id,
    });

  const parsed = submitSchema.safeParse({
    projectId: formData.get("projectId"),
    noteForReviewer: formText(formData.get("noteForReviewer")) || undefined,
    description: formText(formData.get("description")) || undefined,
    githubUrl: formText(formData.get("githubUrl")) || undefined,
    demoUrl: formText(formData.get("demoUrl")) || undefined,
    journalUrl: formText(formData.get("journalUrl")) || undefined,
    journalHours: formText(formData.get("journalHours"))?.trim() || undefined,
    thumbnailUrl: formText(formData.get("thumbnailUrl")) || undefined,
    aiDeclaration: formText(formData.get("aiDeclaration")) || undefined,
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
  if (parsed.data.journalUrl) {
    if (!isGithubJournalUrl(parsed.data.journalUrl)) {
      return reportSubmitFailure(journalUrlHint, { userId: user.id });
    }
    shipUpdates.journalUrl = parsed.data.journalUrl;
  }
  if (parsed.data.thumbnailUrl)
    shipUpdates.thumbnailUrl = parsed.data.thumbnailUrl;
  if (parsed.data.aiDeclaration)
    shipUpdates.aiDeclaration = parsed.data.aiDeclaration;
  const project = await prisma.project.findFirst({
    where: {
      id: parsed.data.projectId,
      deletedAt: null,
      members: { some: { userId: user.id } },
    },
    select: {
      id: true,
      title: true,
      description: true,
      githubUrl: true,
      demoUrl: true,
      journalUrl: true,
      hackatimeProjects: true,
      thumbnailUrl: true,
      track: true,
      permanentlyRejectedAt: true,
    },
  });
  if (!project)
    return reportSubmitFailure("Project not found.", {
      userId: user.id,
      projectId: parsed.data.projectId,
    });
  if (project.permanentlyRejectedAt) {
    return reportSubmitFailure(permanentlyRejectedMessage, {
      userId: user.id,
      projectId: project.id,
    });
  }
  const isReship = (await reshipBaselineHours(prisma, project.id, user.id)) !== null;
  const projectApproved =
    isReship ||
    (await prisma.submission.count({
      where: { projectId: project.id, status: "ACCEPTED" },
    })) > 0;
  const repoConflict = await findRepoConflictMessage({
    githubUrl: (projectApproved ? null : parsed.data.githubUrl) ?? project.githubUrl,
    makerId: user.id,
    projectId: project.id
  });
  if (repoConflict) {
    return reportSubmitFailure(repoConflict, {
      userId: user.id,
      projectId: project.id
    });
  }
  const progressAttested = formData.get("progressAttested") === "true";
  if (!progressAttested && isReship) {
    return reportSubmitFailure(progressAttestationMissing, {
      userId: user.id,
      projectId: project.id,
    });
  }

  let selection: ReshipSelection | null = null;
  if (isReship) {
    const picked = readHackatimeProjects(formData);
    const names = picked.ready ? hackatimeProjectList.safeParse(picked.value) : null;
    if (names && !names.success) {
      return reportSubmitFailure(
        names.error.issues[0]?.message ?? "Check your Hackatime projects.",
        { userId: user.id, projectId: project.id },
      );
    }
    selection = await reshipSelection(project, user.id, names?.data);
    const refusal = selectionRefusal(selection);
    if (refusal) {
      return reportSubmitFailure(refusal, { userId: user.id, projectId: project.id });
    }
  }

  // an approved project keeps its reviewed details; a new link waits on the submission
  const shippedLinks = {
    shippedDemoUrl: changedLink(parsed.data.demoUrl, project.demoUrl),
    shippedThumbnailUrl: changedLink(parsed.data.thumbnailUrl, project.thumbnailUrl),
  };
  if (projectApproved) {
    Object.assign(project, reviewedLinks(shippedLinks, project));
  } else if (Object.keys(shipUpdates).length > 0) {
    const updated = await prisma.project.updateMany({
      where: {
        id: project.id,
        deletedAt: null,
        members: { some: { userId: user.id } },
        submissions: { none: { status: "ACCEPTED" } },
      },
      data: shipUpdates,
    });
    if (updated.count === 0) {
      return reportSubmitFailure(
        "A review just came in for this project. Refresh and submit again.",
        { userId: user.id, projectId: project.id },
      );
    }
    Object.assign(project, shipUpdates);
  }

  const reviewOn = isReviewEnabled();
  const isProduction = process.env.NODE_ENV === "production";
  const hardware = projectTrackIsHardware(project.track);
  const embassyJournal = hardware ? await hardwareJournalSeconds(user.id, project.id) : null;
  const hasEmbassyJournal =
    embassyJournal !== null && (embassyJournal.unclear || embassyJournal.seconds > 0);

  const missing = [
    project.description ? null : "a description",
    project.githubUrl ? null : "a code (GitHub) URL",
    hardware
      ? isGithubJournalUrl(project.journalUrl) || hasEmbassyJournal
        ? null
        : "a journal entry with a Lapse timelapse attached"
      : project.demoUrl
        ? null
        : "a demo URL",
    reviewOn && isProduction && !project.thumbnailUrl ? "a thumbnail image" : null,
  ].filter(Boolean);
  if (missing.length > 0) {
    return reportSubmitFailure(`Add ${missing.join(", ")} before submitting.`, {
      userId: user.id,
      projectId: project.id,
    });
  }

  const prepared = await prepareShippers(project, user.id, selection?.selected);
  if ("error" in prepared) {
    return reportSubmitFailure(prepared.error, {
      userId: user.id,
      projectId: project.id,
      code: prepared.code,
    });
  }
  const { shippers } = prepared;

  let journalSnapshot: {
    journalHours: number | null;
    journalUrl: string;
    journalMarkdown: string;
    journalFetchedAt: Date;
  } | null = null;
  if (hardware && project.journalUrl) {
    const submitterTracked = shippers.some((shipper) => shipper.isSubmitter && shipper.source);
    const journalHours = parsed.data.journalHours;
    if (journalHours === undefined && !submitterTracked) {
      return reportSubmitFailure(
        "Add how many hours you spent, from your journal, before submitting.",
        { userId: user.id, projectId: project.id },
      );
    }
    const journal = await fetchJournal(project.journalUrl);
    if (!journal.ok) {
      return reportSubmitFailure(journal.error, { userId: user.id, projectId: project.id });
    }
    journalSnapshot = {
      journalHours: journalHours === undefined ? null : Math.round(journalHours * 100) / 100,
      journalUrl: project.journalUrl,
      journalMarkdown: stripNul(journal.markdown),
      journalFetchedAt: new Date(),
    };
  }

  const doubleDip = await findDoubleDip({
    codeUrl: project.githubUrl,
    demoUrl: project.demoUrl,
  });
  const [dip] = doubleDip;
  if (!projectApproved) {
    await prisma.project.update({
      where: { id: project.id },
      data: {
        doubleDipYsws: dip?.ysws ?? null,
        doubleDipMatchedOn: dip?.matchedOn ?? null,
        doubleDipCheckedAt: new Date(),
      },
    });
  }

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

  const lockOrder = [...shippers].sort((first, second) =>
    first.userId.localeCompare(second.userId),
  );

  let submission;
  try {
    submission = await withDbRetry(async () => {
      return await prisma.$transaction(
        async (tx) => {
          for (const shipper of lockOrder) {
            await withOp("lockUser", () => lockSubmissionUser(tx, shipper.userId));
          }
          await withOp("lockProject", () =>
            tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${project.id} FOR UPDATE`,
          );
          const current = await withOp("findProject", () =>
            tx.project.findFirst({
              where: {
                id: project.id,
                deletedAt: null,
                members: { some: { userId: user.id } },
              },
            }),
          );
          if (!current) {
            throw new SubmissionAccountingError(
              "Your project or Hackatime link changed. Refresh and submit again.",
            );
          }
          if (current.permanentlyRejectedAt) {
            throw new SubmissionAccountingError(permanentlyRejectedMessage);
          }
          if (selection) {
            await withOp("applyHackatimeSelection", () =>
              applyHackatimeSelection(tx, project.id, user.id, selection),
            );
          }
          const shipped = selection
            ? { ...current, hackatimeProjects: selection.isOwner ? selection.selected : current.hackatimeProjects }
            : current;
          const links = projectApproved ? reviewedLinks(shippedLinks, current) : current;
          if (
            !shipped.description ||
            !shipped.githubUrl ||
            (hardware
              ? !isGithubJournalUrl(shipped.journalUrl) && !hasEmbassyJournal
              : !links.demoUrl) ||
            (reviewOn && isProduction && !links.thumbnailUrl)
          ) {
            throw new SubmissionAccountingError(
              "Complete your project and profile before submitting.",
            );
          }
          if (!hardware) {
            await withOp("assertRosterShippingReady", () =>
              assertRosterShippingReady(tx, shipped.id),
            );
          }
          const created: Submission[] = [];
          for (const shipper of shippers) {
            if (
              !shipper.isSubmitter &&
              (await withOp("findTeammateCovered", () =>
                teammateAlreadyCovered(tx, shipped.id, shipper.userId),
              ))
            ) {
              continue;
            }
            // the repo can be set in this same submit, which can turn it into a reship
            if (
              shipper.isSubmitter &&
              !progressAttested &&
              (await reshipBaselineHours(tx, shipped.id, shipper.userId)) !== null
            ) {
              throw new SubmissionAccountingError(progressAttestationMissing);
            }
            const baselineHours =
              shipper.isSubmitter && progressAttested
                ? await withOp("reshipBaseline", () =>
                    reshipBaselineHours(tx, shipped.id, shipper.userId),
                  )
                : null;
            const approvedShips =
              baselineHours === null
                ? []
                : await approvedShipsOf(tx, shipped.id, shipper.userId);
            const journalNewestAt = await withOp("assertShipperReady", () =>
              assertShipperReady(tx, shipped, shipper, (source) =>
                assertSubmissionCanBeCreated(tx, shipper.userId, shipped.id, source, {
                  reship: baselineHours !== null,
                  forTeammate: !shipper.isSubmitter,
                  countedShipIds: approvedShips.map((earlier) => earlier.id),
                }),
              ),
            );
            const newSeconds =
              baselineHours === null || !shipper.source
                ? shipper.trackedSeconds
                : newShipSeconds(
                    approvedShips,
                    shipper.source.hackatimeSourceUid,
                    shipper.sourceProjects,
                    shipper.trackedSeconds,
                  );
            if (baselineHours !== null && shipper.source) {
              const shortfall = shortOfReshipProgress(newSeconds);
              if (shortfall) throw new SubmissionAccountingError(shortfall);
            }
            const membership = await withOp("findOrgMember", () =>
              tx.orgMember.findFirst({
                where: { userId: shipper.userId },
                orderBy: { id: "asc" },
              }),
            );
            if (shipper.source) {
              await withOp("sweepUnclaimedSeconds", () =>
                sweepUnclaimedSecondsInTx(
                  tx,
                  shipper.userId,
                  shipped.id,
                  shipper.trackedSeconds,
                ),
              );
            }
            const row = await withOp("createSubmission", () =>
              tx.submission.create({
                data: {
                  userId: shipper.userId,
                  // taken under the locks, and never before an entry it counted, even when
                  // another server's clock runs ahead
                  createdAt: new Date(Math.max(Date.now(), +(journalNewestAt ?? 0))),
                  orgId: membership?.orgId ?? null,
                  projectId: shipped.id,
                  title: stripNul(shipped.title),
                  description: stripNul(shipped.description),
                  url: shipped.githubUrl ?? shipped.demoUrl,
                  noteForReviewer: shipper.isSubmitter
                    ? parsed.data.noteForReviewer
                    : undefined,
                  hackatimeHours: shipper.source
                    ? Math.round((newSeconds / 3600) * 100) / 100
                    : null,
                  ...(baselineHours === null
                    ? {}
                    : {
                        reshipBaselineHours: baselineHours,
                        countedShipIds: approvedShips.map((earlier) => earlier.id),
                        progressAttestedAt: new Date(),
                      }),
                  ...(shipper.source ?? {}),
                  hackatimeWaived: !shipper.source,
                  ...(shipper.timedByJournal
                    ? { measuredJournalSeconds: Math.round(shipper.trackedSeconds) }
                    : {}),
                  ...(shipper.isSubmitter && projectApproved ? shippedLinks : {}),
                  ...(shipper.isSubmitter && journalSnapshot ? journalSnapshot : {}),
                  teamLeadSubmissionId: created[0]?.id ?? null,
                },
              }),
            );
            created.push(row);
          }
          await withOp("queueShoutout", () => enqueueShipShoutout(tx, user.id, created));
          return created[0]!;
        },
        { isolationLevel: "ReadCommitted" },
      );
    });
  } catch (caught) {
    const error =
      caught instanceof RosterMissingEvidenceError
        ? await withRosterNames(caught)
        : caught;
    const isKnown =
      error instanceof SubmissionAccountingError ||
      error instanceof ProjectMembershipError;
    const code = (error as { code?: unknown }).code;
    const op = (error as { op?: string }).op;
    const prismaMsg = prismaErrorMessage(code as string | undefined);
    const message = isKnown
      ? error.message
      : isInvalidTextEncodingError(error)
        ? invalidTextMessage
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

  if (reviewOn) {
    const held = submission.projectId
      ? await prisma.project.findUnique({
          where: { id: submission.projectId },
          select: { flaggedAt: true },
        })
      : null;
    if (held?.flaggedAt) {
      revalidatePath("/me/projects");
      return {
        ok: "Submitted and queued. An admin is reviewing this project, so it hasn't been forwarded for review yet.",
      };
    }
    const sent = await sendSubmissionToReview(submission.id);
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
      revalidatePath("/me/projects");
      revalidatePath("/me/leaderboard");
      return {
        error:
          "Saved, but it hasn't gone out for review yet. Nothing is lost. Try again from the message envelope at the top of this page in a moment.",
      };
    }
  }

  revalidatePath("/me/projects");
  revalidatePath("/me/leaderboard");
  return {
    ok: reviewOn
      ? "Submitted. Your project is out for review."
      : "Submitted. Your project is now in the gallery.",
  };
}

export async function retryAriSendAction(
  _prev: SubmitFormState,
  formData: FormData,
): Promise<SubmitFormState> {
  const user = await getActiveUser();
  if (!user) redirect(SIGNIN_URL);
  if (!isReviewEnabled())
    return reportSubmitFailure("Review is not enabled.", {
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

  const sent = await sendSubmissionToReview(submission.id);
  revalidatePath("/me/projects");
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
  if (sent.journalReview) return { ok: "Your project is with our reviewers." };
  return sent.updated
    ? { ok: "Sent your updated details to Ari." }
    : { ok: "Sent to Ari. Review is underway." };
}
