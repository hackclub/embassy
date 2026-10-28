import { describe, expect, test } from "bun:test";
import { createEmbassyTools } from "@/lib/slack-ai-embassy";

function toolsWith(options: {
  counts?: Array<{ status: string; count: number }>;
  oldest?: Date | null;
}) {
  return createEmbassyTools({
    countsByStatus: async () => options.counts ?? [],
    oldestQueuedAt: async () => options.oldest ?? null
  });
}

describe("embassy queue stats", () => {
  test("reports submissions waiting for review", async () => {
    const embassy = toolsWith({
      counts: [
        { status: "SUBMITTED", count: 12 },
        { status: "ACCEPTED", count: 40 }
      ],
      oldest: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
    });

    const result = (await embassy.run("embassy_queue_stats", {})) as {
      waitingForReview: number;
      oldestQueuedDays: number | null;
      byStatus: Record<string, number>;
    };

    expect(result.waitingForReview).toBe(12);
    expect(result.oldestQueuedDays).toBe(3);
    expect(result.byStatus).toEqual({ SUBMITTED: 12, ACCEPTED: 40 });
  });

  test("reports an empty queue", async () => {
    const embassy = toolsWith({ counts: [], oldest: null });

    const result = (await embassy.run("embassy_queue_stats", {})) as {
      waitingForReview: number;
      oldestQueuedDays: number | null;
    };

    expect(result.waitingForReview).toBe(0);
    expect(result.oldestQueuedDays).toBeNull();
  });

  test("rejects unknown tools", async () => {
    const embassy = toolsWith({});

    expect(await embassy.run("slack_channel_stats", {})).toEqual({
      error: "unknown_tool",
      tool: "slack_channel_stats"
    });
  });
});
