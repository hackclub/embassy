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

export const unmarkedZineNote =
  "The project has a zine, but it was not marked as valid, so the base rate was paid.";

// true when the only thing missing for the zine rate was the reviewer's tick
export async function zineLeftUnmarked(
  transaction: Prisma.TransactionClient,
  ticked: boolean,
  projectId: string | null,
): Promise<boolean> {
  return (
    !ticked &&
    (await projectHasZine(transaction, projectId)) &&
    (await getZineBonusEnabled(transaction))
  );
}
