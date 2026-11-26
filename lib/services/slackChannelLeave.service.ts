import { prisma } from "@/lib/prisma";

export type ChannelLeave = {
  slackId: string;
  channelId: string;
};

export function parseMemberLeftEvent(body: unknown): ChannelLeave | null {
  if (!body || typeof body !== "object") return null;
  const { type, event } = body as { type?: unknown; event?: unknown };
  if (type !== "event_callback" || !event || typeof event !== "object")
    return null;
  const { type: eventType, user, channel } = event as {
    type?: unknown;
    user?: unknown;
    channel?: unknown;
  };
  if (eventType !== "member_left_channel") return null;
  if (typeof user !== "string" || typeof channel !== "string") return null;
  if (!user || !channel) return null;
  return { slackId: user, channelId: channel };
}

export async function recordChannelLeaves(
  leaves: ChannelLeave[],
): Promise<number> {
  if (leaves.length === 0) return 0;
  const created = await prisma.slackChannelLeave.createMany({
    data: leaves,
    skipDuplicates: true,
  });
  return created.count;
}

export async function leftSlackIds(channelId: string): Promise<Set<string>> {
  const rows = await prisma.slackChannelLeave.findMany({
    where: { channelId },
    select: { slackId: true },
  });
  return new Set(rows.map((row) => row.slackId));
}
