import type { Prisma } from "@/generated/prisma/client";
import { getZineBonusEnabled } from "@/lib/appSettings";
import { findRepoFile, type RepoFileLookup } from "@/lib/github";
import { imagePublicBase } from "@/lib/r2-public-url";
import { isUploadedZineUrl } from "@/lib/zine";

export const zineRepoFileName = "zine.pdf";

export const zineRepoMissingMessage =
  "Your zine must also be in your GitHub repo as zine.pdf before you can submit. Add it to the repo and try again.";

export type ZineRepoVerdict = "notNeeded" | RepoFileLookup;

type ProjectReader = Pick<Prisma.TransactionClient, "project">;

export async function zineRepoVerdict(
  client: ProjectReader,
  projectId: string | null,
  base: string | null = imagePublicBase(),
  lookup: typeof findRepoFile = findRepoFile,
): Promise<ZineRepoVerdict> {
  if (!projectId) return "notNeeded";
  const project = await client.project.findUnique({
    where: { id: projectId },
    select: { zineUrl: true, userId: true, githubUrl: true },
  });
  if (!project || !isUploadedZineUrl(project.zineUrl, project.userId, base)) return "notNeeded";
  return lookup(project.githubUrl, zineRepoFileName);
}

export function zineBonusAllowed(hasUploadedZine: boolean, verdict: ZineRepoVerdict): boolean {
  return hasUploadedZine && verdict === "found";
}

export async function zineBonusVerdict(
  client: ProjectReader & Pick<Prisma.TransactionClient, "appSetting">,
  projectId: string | null,
): Promise<ZineRepoVerdict> {
  if (!(await getZineBonusEnabled(client))) return "notNeeded";
  return zineRepoVerdict(client, projectId);
}
