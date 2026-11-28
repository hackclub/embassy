import type { Prisma } from "@/generated/prisma/client";

export async function projectHasZine(
  tx: Prisma.TransactionClient,
  projectId: string | null,
): Promise<boolean> {
  if (!projectId) return false;
  const project = await tx.project.findUnique({
    where: { id: projectId },
    select: { zineUrl: true },
  });
  return Boolean(project?.zineUrl?.trim());
}
