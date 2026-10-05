export type StreetAddressParts = {
  line1: string | null;
  line2: string | null;
};

function toLines(input: string | null | undefined): string[] {
  return (input ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function flatten(input: string | null | undefined): string {
  return toLines(input).join(", ");
}

export function splitStreetAddress(
  raw: string | null | undefined,
  explicitLine2: string | null | undefined = null,
): StreetAddressParts {
  const lines = toLines(raw);

  if (lines.length === 0) {
    return { line1: null, line2: flatten(explicitLine2) || null };
  }

  const [first, ...rest] = lines;
  return {
    line1: first || null,
    line2: rest.join(", ") || flatten(explicitLine2) || null,
  };
}
