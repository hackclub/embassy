import { prisma } from "@/lib/prisma";

const hitToleranceHours = 0.05;
const recentDays = 30;

type HoursPair = { ariReportedHours: number | null; ariApprovedHours: number | null };

export type AriHitRate = {
  compared: number;
  hits: number;
  misses: number;
  hitRate: number | null;
  extraHours: number;
};

export function summarizeAriHitRate(rows: readonly HoursPair[]): AriHitRate {
  let compared = 0;
  let hits = 0;
  let extraHours = 0;
  for (const row of rows) {
    if (row.ariReportedHours == null || row.ariApprovedHours == null) continue;
    compared += 1;
    const difference = row.ariReportedHours - row.ariApprovedHours;
    if (Math.abs(difference) < hitToleranceHours) hits += 1;
    else if (difference > 0) extraHours += difference;
  }
  return {
    compared,
    hits,
    misses: compared - hits,
    hitRate: compared === 0 ? null : hits / compared,
    extraHours,
  };
}

export async function loadAriHitRate(): Promise<{ recent: AriHitRate; allTime: AriHitRate }> {
  const rows = await prisma.submission.findMany({
    where: {
      status: "ACCEPTED",
      ariReportedHours: { not: null },
      ariApprovedHours: { not: null },
    },
    select: { ariReportedHours: true, ariApprovedHours: true, reviewedAt: true },
  });
  const cutoff = Date.now() - recentDays * 24 * 60 * 60 * 1000;
  return {
    recent: summarizeAriHitRate(
      rows.filter((row) => row.reviewedAt != null && row.reviewedAt.getTime() >= cutoff),
    ),
    allTime: summarizeAriHitRate(rows),
  };
}
