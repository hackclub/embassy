// postgres text columns reject the nul character, so it never reaches an insert
export function stripNul(value: string): string;
export function stripNul(value: string | null | undefined): string | undefined;
export function stripNul(value: string | null | undefined): string | undefined {
  return value == null ? undefined : value.replaceAll("\u0000", "");
}

export function formText(value: FormDataEntryValue | null): string | undefined {
  return typeof value === "string" ? stripNul(value) : undefined;
}

// prisma reports postgres 22021 (invalid byte sequence) as P2039 with the
// original code nested in the driver adapter error
export function isInvalidTextEncodingError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const seen = new Set<unknown>();
  const stack: unknown[] = [error];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node !== "object" || node === null || seen.has(node)) continue;
    seen.add(node);
    const record = node as Record<string, unknown>;
    if (record.originalCode === "22021" || record.code === "22021") return true;
    stack.push(...Object.values(record));
  }
  return false;
}

export const invalidTextMessage =
  "Some of your text contains a character we can't save. Remove any odd or invisible characters and try again.";
