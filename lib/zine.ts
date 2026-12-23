import type { Prisma } from "@/generated/prisma/client";
import { imagePublicBase } from "@/lib/r2-public-url";

const uploadedZinePath = /^([a-zA-Z0-9_-]+)\/[a-f0-9]{32}\.webp$/;

// the bonus pays out on approval, so only count zines a current member uploaded through our own uploader
export function isUploadedZineUrl(
  url: string | null | undefined,
  ownerId: string | null = null,
  base: string | null = imagePublicBase(),
): boolean {
  const trimmed = url?.trim();
  if (!trimmed || !base) return false;
  const prefix = `${base.replace(/\/+$/, "")}/zines/`;
  if (!trimmed.startsWith(prefix)) return false;
  const match = uploadedZinePath.exec(trimmed.slice(prefix.length));
  if (!match) return false;
  return ownerId === null || match[1] === ownerId;
}

export async function projectHasZine(
  transaction: Prisma.TransactionClient,
  projectId: string | null,
  base: string | null = imagePublicBase(),
): Promise<boolean> {
  if (!projectId) return false;
  const project = await transaction.project.findUnique({
    where: { id: projectId },
    select: { zineUrl: true, userId: true, members: { select: { userId: true } } },
  });
  if (!project) return false;
  return [project.userId, ...project.members.map((member) => member.userId)].some((uploader) =>
    isUploadedZineUrl(project.zineUrl, uploader, base),
  );
}
