"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
import { MAX_REVIEWABLE_HOURS } from "@/lib/constants";

export type ReviewFormState = { error?: string; ok?: boolean } | undefined;

export async function reviewSubmissionAction(
  _prev: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> {
  const reviewer = await getCurrentUserWithRole();
  if (!reviewer) redirect("/api/auth/signin?callbackUrl=/admin/submissions");
  if (!hasRole(reviewer.role, "ADMIN")) {
    return { error: "You need admin access." };
  }

  const submissionId = String(formData.get("submissionId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const reviewReason = String(formData.get("reviewReason") ?? "").trim();
  if (!submissionId || !["ACCEPTED", "REJECTED"].includes(decision)) {
    return { error: "Invalid review." };
  }
  if (reviewReason.length < 3) {
    return { error: "Add a reason for your decision — the student will see it." };
  }
  if (reviewReason.length > 2000) {
    return { error: "Reason is too long (maximum 2000 characters)." };
  }

  const rawHours = formData.get("hoursOverride");
  const hoursOverride =
    typeof rawHours === "string" && rawHours.trim() !== ""
      ? Number(rawHours)
      : null;
  if (
    hoursOverride !== null &&
    (!Number.isFinite(hoursOverride) ||
      hoursOverride < 0 ||
      hoursOverride > MAX_REVIEWABLE_HOURS)
  ) {
    return { error: `Hours must be between 0 and ${MAX_REVIEWABLE_HOURS}.` };
  }

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
  });
  if (!submission) return { error: "Submission not found." };
  if (submission.ariSubmissionId) {
    return { error: "This submission is managed by Ari — decisions arrive via webhook." };
  }

  try {
    if (decision === "ACCEPTED") {
      const hours = hoursOverride ?? submission.hackatimeHours ?? 0;
      const credits = creditsForHours(hours);

      await prisma.$transaction(async (tx) => {
        // guarded so two concurrent accepts can't double-pay
        const claimed = await tx.submission.updateMany({
          where: { id: submission.id, creditsAwarded: null },
          data: {
            status: "ACCEPTED",
            creditsAwarded: credits,
            reviewedById: reviewer.id,
            reviewedAt: new Date(),
            reviewReason,
          },
        });
        if (claimed.count === 0) {
          throw new Error("ALREADY_REVIEWED");
        }
        await addCredits(
          {
            userId: submission.userId,
            amount: credits,
            type: "EARNED",
            submissionId: submission.id,
            description: `Credits for accepted submission: ${submission.title}`,
          },
          tx,
        );
      });
    } else {
      await prisma.submission.update({
        where: { id: submission.id },
        data: {
          status: "REJECTED",
          reviewedById: reviewer.id,
          reviewedAt: new Date(),
          reviewReason,
        },
      });
    }
  } catch (e) {
    if (e instanceof Error && e.message === "ALREADY_REVIEWED") {
      return { error: "This submission was already accepted." };
    }
    return { error: "Couldn't save the review. Try again." };
  }

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: decision === "ACCEPTED" ? "SUBMISSION_ACCEPTED" : "SUBMISSION_REJECTED",
    actor: reviewer.id,
    actorType: "ADMIN",
    afterValue: { decision, reviewReason },
    description: `${decision === "ACCEPTED" ? "Accepted" : "Rejected"} submission "${submission.title}"`,
  });

  revalidatePath("/admin/submissions");
  revalidatePath("/admin/submissions/" + submission.id);
  revalidatePath("/me");
  return { ok: true };
}
