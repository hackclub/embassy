export type PreferredNameUser = {
  displayName?: string | null;
  name?: string | null;
  email?: string | null;
};

export function preferredName(
  user: PreferredNameUser | null | undefined,
  fallback = "Unknown",
): string {
  return user?.displayName ?? user?.name ?? user?.email ?? fallback;
}