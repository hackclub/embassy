import { prisma } from "@/lib/prisma";
import {
  flagProject,
  liftPermanentRejection,
  permanentlyRejectProject,
  ProjectAdminError,
  unflagProject,
} from "@/lib/services/adminProjects.service";
import {
  pushOneSubmissionToUnified,
  resendSubmission,
  revertSubmission,
  setSubmissionStatus,
} from "@/lib/services/adminSubmissions.service";
import { conflict, notFound } from "../../errors";
import type { AdminContext } from "../../module";
import { apiServiceActor } from "../../serviceActor";
import { ok } from "../../types";
import { apiErrorFor } from "../shared/serviceErrors";
import {
  projectDetail,
  serializeSubmission,
  submissionSelect,
} from "./serialize";

async function guarded<Value>(run: () => Promise<Value>): Promise<Value> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ProjectAdminError) {
      throw apiErrorFor(error.kind, error.message);
    }
    throw error;
  }
}

async function projectAnswer(context: AdminContext) {
  return ok(
    await projectDetail(context.params.id as string, context.claims.pii),
  );
}

async function submissionAnswer(submissionId: string) {
  const row = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: submissionSelect,
  });
  if (!row) throw notFound("No such submission.");
  return ok({ submission: serializeSubmission(row) });
}

export async function flagHandler(
  context: AdminContext<object, { reason: string }>,
) {
  const actor = await apiServiceActor(context);
  await guarded(() =>
    flagProject({
      actor,
      projectId: context.params.id as string,
      reason: context.body.reason,
    }),
  );
  return projectAnswer(context);
}

export async function unflagHandler(context: AdminContext) {
  const actor = await apiServiceActor(context);
  await guarded(() =>
    unflagProject({ actor, projectId: context.params.id as string }),
  );
  return projectAnswer(context);
}

export async function rejectPermanentlyHandler(
  context: AdminContext<object, { reason: string }>,
) {
  const actor = await apiServiceActor(context);
  await guarded(() =>
    permanentlyRejectProject({
      actor,
      projectId: context.params.id as string,
      reason: context.body.reason,
    }),
  );
  return projectAnswer(context);
}

export async function liftRejectionHandler(context: AdminContext) {
  const actor = await apiServiceActor(context);
  await guarded(() =>
    liftPermanentRejection({ actor, projectId: context.params.id as string }),
  );
  return projectAnswer(context);
}

export async function resendHandler(context: AdminContext) {
  const submissionId = context.params.id as string;
  const actor = await apiServiceActor(context);
  const { sent } = await guarded(() =>
    resendSubmission({ actor, submissionId }),
  );
  if (!sent.ok)
    throw conflict("The resend failed. Check the submission and try again.");
  return submissionAnswer(submissionId);
}

export async function unifiedPushHandler(context: AdminContext) {
  const submissionId = context.params.id as string;
  const actor = await apiServiceActor(context);
  const { result } = await guarded(() =>
    pushOneSubmissionToUnified({ actor, submissionId }),
  );
  if (!result.ok)
    throw conflict(
      "The Unified push failed. See unified.error on the submission.",
    );
  return submissionAnswer(submissionId);
}

export async function revertHandler(
  context: AdminContext<
    object,
    { reason: string; reverseCredits: boolean; removeUnified: boolean }
  >,
) {
  const submissionId = context.params.id as string;
  const actor = await apiServiceActor(context);
  await guarded(() =>
    revertSubmission({
      actor,
      submissionId,
      reason: context.body.reason,
      reverseCredits: context.body.reverseCredits,
      removeUnified: context.body.removeUnified,
    }),
  );
  return submissionAnswer(submissionId);
}

export async function statusHandler(
  context: AdminContext<
    object,
    { status: "draft" | "submitted" | "rejected"; reason: string }
  >,
) {
  const submissionId = context.params.id as string;
  const actor = await apiServiceActor(context);
  await guarded(() =>
    setSubmissionStatus({
      actor,
      submissionId,
      status: context.body.status.toUpperCase() as
        "DRAFT" | "SUBMITTED" | "REJECTED",
      reason: context.body.reason,
    }),
  );
  return submissionAnswer(submissionId);
}
