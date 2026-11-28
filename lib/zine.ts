import type { Prisma } from "@/generated/prisma/client";
import { imagePublicBase } from "@/lib/r2-public-url";

// the bonus pays out on approval, so only count zines that went through our own uploader
export function isUploadedZineUrl(
  url: string | null | undefined,
  base: string | null = imagePublicBase(),
): boolean {
  const trimmed = url?.trim();
  if (!trimmed || !base) return false;
  return trimmed.startsWith(`${base.replace(/\/+$/, "")}/zines/`);
}

export async function projectHasZine(
  transaction: Prisma.TransactionClient,
  projectId: string | null,
  base: string | null = imagePublicBase(),
): Promise<boolean> {
  if (!projectId) return false;
  const project = await transaction.project.findUnique({
    where: { id: projectId },
    select: { zineUrl: true },
  });
  return isUploadedZineUrl(project?.zineUrl, base);
}
