export type NameParts = { firstName: string; lastName: string } | null;

// YSWS takes the name as two separate columns, so a preferred name has to be split
// before it can go there. A preferred name is often one word, and putting it in First
// Name alone would leave Last Name empty, which the YSWS push treats as a missing
// required field and refuses. So a name that does not split falls back to the legal
// first and last rather than sending half a name.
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