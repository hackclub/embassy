import { prisma } from "@/lib/prisma";
import { stampAmount } from "../../currency";

export async function balanceSummary(userId: string, available: number) {
  const sums = await prisma.creditTransaction.groupBy({
    by: ["type"],
    where: { userId },
    _sum: { amount: true },
  });
  const sumOf = (type: string) =>
    sums.find((row) => row.type === type)?._sum.amount ?? 0;
  return {
    earned: stampAmount(sumOf("EARNED")),
    adjustments: stampAmount(sumOf("ADJUSTED")),
    // refunds net against spending, so spent is what the user is still out
    spent: stampAmount(-(sumOf("SPENT") + sumOf("REFUNDED"))),
    reserved: stampAmount(0),
    available: stampAmount(available),
  };
}

export async function revertShortfall(
  userId: string,
  available: number,
  projectId?: string,
) {
  const latest = await prisma.submission.findFirst({
    where: {
      userId,
      status: "ACCEPTED",
      creditsAwarded: { gt: 0 },
      ...(projectId ? { projectId } : {}),
    },
    orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
    select: { creditsAwarded: true },
  });
  const awarded = latest?.creditsAwarded ?? 0;
  const short = awarded - available;
  return short > 0 ? stampAmount(short) : null;
}
