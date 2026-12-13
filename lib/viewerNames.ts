import { fetchSlackDisplayName } from "@/lib/slack-avatar";

export type NamedUser = {
  slackId?: string | null;
  displayName?: string | null;
  name?: string | null;
};

const nameLookupBudgetMs = 1500;

export async function slackNamesFor(
  slackIds: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const uniqueIds = [
    ...new Set(slackIds.filter((slackId): slackId is string => Boolean(slackId))),
  ];
  const names = new Map<string, string>();
  await Promise.all(
    uniqueIds.map(async (slackId) => {
      const name = await Promise.race([
        fetchSlackDisplayName(slackId),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), nameLookupBudgetMs)),
      ]);
      if (name) names.set(slackId, name);
    }),
  );
  return names;
}

export function nameSelectFor(canViewNames: boolean) {
  return { slackId: true, name: canViewNames, displayName: canViewNames } as const;
}

export function viewerName(
  user: NamedUser | null | undefined,
  slackNames: Map<string, string>,
  canViewNames: boolean,
  fallback = "Unknown",
): string {
  if (!user) return fallback;
  const slackName = user.slackId ? slackNames.get(user.slackId) : undefined;
  if (!canViewNames) return slackName || fallback;
  return user.displayName?.trim() || user.name?.trim() || slackName || fallback;
}
