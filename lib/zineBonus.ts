import type { Prisma } from "@/generated/prisma/client";
import { getZineBonusEnabled } from "@/lib/appSettings";
import { projectHasZine } from "@/lib/zine";

export async function zineBonusFor(
  transaction: Prisma.TransactionClient,
  ticked: boolean,
  projectId: string | null,
): Promise<boolean> {
  return (
    ticked &&
    (await getZineBonusEnabled(transaction)) &&
    (await projectHasZine(transaction, projectId))
  );
}
