"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import logger from "@/lib/logger";
import { deleteZineUpload } from "@/lib/r2";
import { lockedSubmissionStatuses } from "@/lib/submission-status";

export type RemoveZineResult = { ok?: string; error?: string };

export async function removeZineAction(projectId: string): Promise<RemoveZineResult> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me");

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      deletedAt: null,
      OR: [{ userId: user.id }, { members: { some: { userId: user.id } } }],
    },
    select: {
      id: true,
      userId: true,
      zineUrl: true,
      submissions: {
        where: { status: { in: [...lockedSubmissionStatuses] } },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!project) return { error: "Project not found." };
  if (project.submissions.length > 0) {
    return { error: "This project is submitted or approved, so its zine is locked." };
  }
  if (!project.zineUrl) return { ok: "No zine to remove." };

  const removedUrl = project.zineUrl;
  const cleared = await prisma.project.updateMany({
    where: { id: project.id, zineUrl: removedUrl },
    data: { zineUrl: null },
  });
  if (cleared.count === 0) return { error: "The zine changed. Refresh and try again." };

  const stillUsed = await prisma.project.findFirst({
    where: { zineUrl: removedUrl },
    select: { id: true },
  });
  if (!stillUsed) {
    try {
      await deleteZineUpload(removedUrl, project.userId);
    } catch (error) {
      logger.warn({ err: error, projectId: project.id }, "zine removed but its stored file could not be deleted");
    }
  }

  revalidatePath("/me/projects");
  return { ok: "Zine removed." };
}
