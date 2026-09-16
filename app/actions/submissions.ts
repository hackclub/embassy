"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/org";
import { getProjectHackatimeHours } from "@/lib/hackatime";
import {
  MAX_PENDING_SUBMISSIONS_PER_USER,
  YSWS_START_DATE,
} from "@/lib/constants";
import {
  isAriEnabled,
  sendSubmissionToAri,
  withdrawSubmissionFromAri,
} from "@/lib/ari";

const submitSchema = z.object({
  projectId: z.string().min(1, "Choose a project to submit."),
  noteForReviewer: z
    .string()
    .trim()
    .max(2000, "Note to reviewer is too long (maximum 2000 characters)")
    .optional(),
});

export type SubmitFormState = { error?: string; ok?: string } | undefined;

const SIGNIN_URL = "/api/auth/signin?callbackUrl=/me/projects";

export async function submitProjectAction(
  _prev: SubmitFormState,
  formData: FormData,
): Promise<SubmitFormState> {
  const user = await getCurrentUser();
  if (!user) redirect(SIGNIN_URL);

  const parsed = submitSchema.safeParse({
    projectId: formData.get("projectId"),
    noteForReviewer: (formData.get("noteForReviewer") as string) || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details." };
  }

  const project = await prisma.project.findFirst({
    where: { id: parsed.data.projectId, userId: user.id },
    select: {
      id: true,
      title: true,
      description: true,
      githubUrl: true,
      demoUrl: true,
      hackatimeProject: true,
      thumbnailUrl: true,
    },
  });
  if (!project) return { error: "Project not found." };

  const ariOn = isAriEnabled();

  const missing = [
    project.description ? null : "a description",
    project.githubUrl ? null : "a code (GitHub) URL",
    project.demoUrl ? null : "a demo URL",
    project.hackatimeProject ? null : "the Hackatime project link",
    ariOn && !project.thumbnailUrl ? "a thumbnail image" : null,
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

  const existing = await prisma.submission.findFirst({
    where: { projectId: project.id, status: { not: "REJECTED" } },
    select: { status: true },
  });
  if (existing) {
    return {
      error:
        existing.status === "ACCEPTED"
          ? "This project was already accepted."
          : "This project is already under review.",
    };
  }

  const pendingCount = await prisma.submission.count({
    where: { userId: user.id, status: "SUBMITTED" },
  });
  if (pendingCount >= MAX_PENDING_SUBMISSIONS_PER_USER) {
    return {
      error: `You already have ${pendingCount} submissions awaiting review. Wait for a decision before submitting more.`,
    };
  }

  const membership = await prisma.orgMember.findFirst({
    where: { userId: user.id },
    orderBy: { id: "asc" },
  });

  const hackatimeHours = await getProjectHackatimeHours(
    user.id,
    project.hackatimeProject ?? "",
    YSWS_START_DATE,
  );

  const submission = await prisma.submission.create({
    data: {
      userId: user.id,
      orgId: membership?.orgId ?? null,
      projectId: project.id,
      title: project.title,
      description: project.description,
      url: project.githubUrl ?? project.demoUrl,
      noteForReviewer: parsed.data.noteForReviewer,
      hackatimeHours,
    },
  });

  if (ariOn) {
    const sent = await sendSubmissionToAri(submission.id);
    if (!sent.ok) {
      revalidatePath("/me");
      revalidatePath("/me/projects");
      revalidatePath("/me/leaderboard");
      return {
        error: `Saved, but Ari couldn't take it yet (${sent.error}). Retry from your project card.`,
      };
    }
  }

  revalidatePath("/me");
  revalidatePath("/me/projects");
  revalidatePath("/me/leaderboard");
  return {
    ok: ariOn
      ? "Submitted. Ari is now reviewing your project."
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

  const projectId = String(formData.get("projectId") ?? "");
  if (!projectId) return { error: "Missing project." };

  const submission = await prisma.submission.findFirst({
    where: { projectId, userId: user.id, status: "SUBMITTED" },
    select: { id: true, ariSubmissionId: true },
  });
  if (!submission) return { error: "No pending submission found." };
  if (submission.ariSubmissionId) return { ok: "Already with Ari." };

  const sent = await sendSubmissionToAri(submission.id);
  revalidatePath("/me");
  revalidatePath("/me/projects");
  return sent.ok
    ? { ok: "Sent to Ari. Review is underway." }
    : { error: `Ari still can't take it (${sent.error}).` };
}

export async function rescindSubmissionAction(
  projectId: string,
): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;

  const submission = await prisma.submission.findFirst({
    where: { projectId, userId: user.id, status: "SUBMITTED" },
    select: { id: true },
  });
  if (!submission) return;

  try {
    await withdrawSubmissionFromAri(submission.id);
  } catch {
    // withdrawing locally anyway; a missed withdraw surfaces via status sync
  }
  await prisma.submission.delete({ where: { id: submission.id } });

  revalidatePath("/me");
  revalidatePath("/me/projects");
  revalidatePath("/me/leaderboard");
}
