import { fetchSlackDisplayName } from "@/lib/slack-avatar";

export async function slackNamesFor(
  slackIds: (string | null)[],
): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(slackIds.filter((slackId) => slackId != null))];
  const names = new Map<string, string>();
  await Promise.all(
    uniqueIds.map(async (slackId) => {
      const name = await fetchSlackDisplayName(slackId);
      if (name) names.set(slackId, name);
    }),
  );
  return names;
}

export function authorName(
  user: { displayName: string | null; slackId: string | null },
  slackNames: Map<string, string>,
): string {
  return (
    (user.slackId ? slackNames.get(user.slackId) : undefined) ||
    user.displayName?.trim() ||
    "a maker"
  );
}
