import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { awaitingReviewStatuses } from "@/lib/submission-status";
import { getThesisStageCounts } from "@/lib/thesisQueue";
import { formatQueueTimestamp, oldestQueueHours } from "@/lib/queue";
import {
  rateLimit,
  RATE_LIMITS,
  createRateLimitResponse,
} from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limit = await rateLimit(request, RATE_LIMITS.queue);
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many requests. Try again shortly.",
    );
  }

  try {
    const now = new Date();
    const [totalProjects, stageCounts, oldestSubmission] = await Promise.all([
      prisma.project.count({ where: { deletedAt: null } }),
      getThesisStageCounts(),
      prisma.submission.findFirst({
        where: { status: { in: [...awaitingReviewStatuses] } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
    ]);

    return NextResponse.json(
      {
        status: "success",
        total_projects: totalProjects,
        project_t1: stageCounts?.t1 ?? null,
        project_t2: stageCounts?.t2 ?? null,
        project_t3: stageCounts?.t3 ?? null,
        fraud_review: stageCounts?.fraud ?? null,
        oldest_hours: oldestQueueHours(
          oldestSubmission?.createdAt ?? null,
          now,
        ),
        timestamp: formatQueueTimestamp(now),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      "queue_stats_failed",
    );
    return NextResponse.json(
      { status: "error", timestamp: formatQueueTimestamp(new Date()) },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
