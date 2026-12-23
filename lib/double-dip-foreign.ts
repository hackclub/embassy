import { prisma } from "@/lib/prisma";
import {
  findDoubleDip,
  isEmbassyEntry,
  type DoubleDipMatch,
} from "@/lib/double-dip";

export async function findForeignDoubleDips(submission: {
  projectId: string | null;
  unifiedAirtableRecordId: string | null;
  unifiedSentAt: Date | null;
  shippedDemoUrl: string | null;
  countedShipIds: string[];
  project: { githubUrl: string | null; demoUrl: string | null } | null;
}): Promise<DoubleDipMatch[]> {
  const projectRows = submission.projectId
    ? await prisma.submission.findMany({
        where: {
          OR: [
            { projectId: submission.projectId },
            { id: { in: submission.countedShipIds } },
          ],
        },
        select: {
          id: true,
          userId: true,
          unifiedAirtableRecordId: true,
          unifiedSentAt: true,
        },
      })
    : [];
  // the code url is shared by the whole project, so an embassy entry for it is
  // our own once any ship of this project (this one, a teammate, any status) has a record
  const ownRecordExists =
    Boolean(submission.unifiedAirtableRecordId || submission.unifiedSentAt) ||
    projectRows.some((row) => row.unifiedAirtableRecordId || row.unifiedSentAt);
  const matches = await findDoubleDip({
    codeUrl: submission.project?.githubUrl ?? null,
    demoUrl: submission.shippedDemoUrl ?? submission.project?.demoUrl ?? null,
  });
  return matches.filter(
    (match) => !(ownRecordExists && isEmbassyEntry(match.ysws)),
  );
}
