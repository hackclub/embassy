import { z } from "zod";

export interface EmbassyQueueCount {
  status: string;
  count: number;
}

export interface EmbassyQueueQueries {
  countsByStatus: () => Promise<EmbassyQueueCount[]>;
  oldestQueuedAt: () => Promise<Date | null>;
}

export const embassyTools = [
  {
    name: "embassy_queue_stats",
    description:
      "How many project submissions are waiting for review, plus counts by submission status.",
    schema: z.object({}),
  },
];

const queuedStatus = "SUBMITTED";

export function createEmbassyTools(queries: EmbassyQueueQueries) {
  async function run(
    name: string,
    _args: Record<string, unknown>,
  ): Promise<unknown> {
    const tool = embassyTools.find((candidate) => candidate.name === name);
    if (!tool) return { error: "unknown_tool", tool: name };

    try {
      const [counts, oldest] = await Promise.all([
        queries.countsByStatus(),
        queries.oldestQueuedAt(),
      ]);

      const byStatus: Record<string, number> = {};
      for (const row of counts) byStatus[row.status] = row.count;

      const queuedDays = oldest
        ? Math.floor((Date.now() - oldest.getTime()) / (24 * 60 * 60 * 1000))
        : null;

      return {
        queue: queuedStatus,
        waitingForReview: byStatus[queuedStatus] ?? 0,
        oldestQueuedDays: queuedDays,
        byStatus,
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : "query_failed",
      };
    }
  }

  return { tools: embassyTools, run };
}
