import { slackNamesFor } from "@/lib/viewerNames";

export { slackNamesFor };

export function authorName(
  user: { slackId: string | null },
  slackNames: Map<string, string>,
): string {
  return (user.slackId ? slackNames.get(user.slackId) : undefined) || "a maker";
}
