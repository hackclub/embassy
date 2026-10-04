// Splitting a multi-line HCA street address across `addressLine1` /
// `addressLine2`.
//
// Lives here rather than inline in `auth.ts` so the one interesting rule can be
// tested without standing up an OAuth callback.
//
// Why it exists: HCA's OIDC `address.street_address` is free text and routinely
// arrives as "123 Example St\nApt 4B". `Address (Line 1)` is a one-line field in
// Unified, so storing the whole string ships an embedded newline into a
// single-line column and leaves Line 2 empty. Confirmed on our own dev data —
// see OPEN_QUESTIONS Q26. `hackclub/beest`'s Airtable sync does the same split,
// which is why this looks like it does.
//
// The single guarantee of this function: **neither half ever contains a
// newline.** Everything below exists to keep that true for every input shape.

export type StreetAddressParts = {
  line1: string | null;
  line2: string | null;
};

/** Normalise line endings and split into trimmed, non-empty lines. */
function toLines(input: string | null | undefined): string[] {
  return (input ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Any free text collapsed onto one line, for values that must not wrap. */
function flatten(input: string | null | undefined): string {
  return toLines(input).join(", ");
}

/**
 * @param raw           HCA `street_address`, if present
 * @param explicitLine2 HCA `extended_address` or a structured `line_2`. Used only
 *                      when the street address did not supply a second line, so
 *                      the two cannot concatenate into "12 High St, Flat 2, Flat 2".
 */
export function splitStreetAddress(
  raw: string | null | undefined,
  explicitLine2: string | null | undefined = null,
): StreetAddressParts {
  const lines = toLines(raw);

  // No usable street address: Line 1 stays null and the explicit value carries
  // Line 2 on its own. Not "" — Unified's field map drops nulls but keeps "".
  if (lines.length === 0) {
    return { line1: null, line2: flatten(explicitLine2) || null };
  }

  const [first, ...rest] = lines;
  return {
    line1: first || null,
    // ", " rather than a newline: the extra lines are already collapsed, and a
    // second newline in Line 2 would reintroduce the exact defect this exists
    // to remove.
    line2: rest.join(", ") || flatten(explicitLine2) || null,
  };
}
