import { invalid } from "./errors";
import { fields, optional, type Field } from "./validation";

export const defaultLimit = 50;
export const maxLimit = 200;
export const maxOffset = 1_000_000;

export interface PageQuery {
  limit: number | undefined;
  cursor: string | undefined;
}

export const pageFields: {
  limit: Field<number | undefined>;
  cursor: Field<string | undefined>;
} = {
  limit: optional(fields.integer({ min: 1, max: maxLimit })),
  cursor: optional(fields.string({ max: 200 })),
};

export interface PageWindow {
  limit: number;
  offset: number;
}

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString("base64url");
}

function parseCursor(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function decodeCursor(cursor: string): number {
  const parsed = parseCursor(cursor) as { o?: unknown } | null;
  const offset = parsed?.o;
  if (
    typeof offset === "number" &&
    Number.isInteger(offset) &&
    offset >= 0 &&
    offset <= maxOffset
  ) {
    return offset;
  }
  throw invalid("cursor is not valid.", "cursor");
}

export function pageWindow(query: PageQuery): PageWindow {
  return {
    limit: query.limit ?? defaultLimit,
    offset: query.cursor ? decodeCursor(query.cursor) : 0,
  };
}

// callers fetch limit + 1 rows so the next page is known without a count
export function buildPage<T>(
  rows: readonly T[],
  window: PageWindow,
  total: number | null = null,
) {
  const hasMore = rows.length > window.limit;
  return {
    data: rows.slice(0, window.limit),
    next_cursor: hasMore ? encodeCursor(window.offset + window.limit) : null,
    total,
  };
}
