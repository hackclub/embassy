import { slackNamesFor } from "@/lib/viewerNames";
import { isSuperadminActor, type McpActor } from "../shared";

type NameRow = { slackId: string | null; displayName?: string | null };

export function actorNameSelect(actor: McpActor) {
  return { slackId: true, displayName: isSuperadminActor(actor) } as const;
}

export async function actorNameResolver(
  actor: McpActor,
  users: (NameRow | null | undefined)[],
): Promise<(user: NameRow | null | undefined) => string | null> {
  if (isSuperadminActor(actor)) return (user) => user?.displayName ?? null;
  const slackNames = await slackNamesFor(users.map((user) => user?.slackId));
  return (user) => (user?.slackId ? slackNames.get(user.slackId) : undefined) ?? null;
}
