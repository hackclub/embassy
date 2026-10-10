export type NameParts = { firstName: string; lastName: string } | null;

export function splitPreferredName(
  preferred: string | null | undefined,
  legalFirst: string | null | undefined,
  legalLast: string | null | undefined,
): NameParts | null {
  const parts = (preferred ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return {
      firstName: parts[0]!,
      lastName: parts.slice(1).join(" "),
    };
  }
  const first = (legalFirst ?? "").trim();
  const last = (legalLast ?? "").trim();
  if (!first || !last) return null;
  return { firstName: first, lastName: last };
}