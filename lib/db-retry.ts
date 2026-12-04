import { createLogger } from "@/lib/logger";

const logger = createLogger({ component: "db-retry" });

// prisma codes for "the database went away": unreachable, timed out, server
// closed the socket, or the pool could not hand out a connection in time.
// P2014 is deadlock: the transaction was rolled back, so retrying is safe.
const transientCodes = new Set(["P1001", "P1002", "P1008", "P1017", "P2014", "P2024"]);

const transientMessage =
  /connection terminated|connection timeout|server closed the connection|can't reach database server|could not connect|econnreset|etimedout|epipe|ehostunreach|enetunreach/i;

export function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && transientCodes.has(code)) return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && transientMessage.test(message);
}

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "23505" || code === "P2002";
}

export type DbRetryOptions = {
  attempts?: number;
  baseDelayMs?: number;
};

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: DbRetryOptions = {},
): Promise<T> {
  const attempts = options.attempts ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 150;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts || !isTransientDbError(error)) throw error;
      logger.warn({ attempt, attempts }, "transient database error, retrying");
      await new Promise((resolve) =>
        setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)),
      );
    }
  }
  throw lastError;
}

// only reads are retried: replaying a write after an ambiguous failure could
// double-apply it, and every caller that needs that is already idempotent by
// its own key.
const retryableOperations = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

export function isRetryableOperation(operation: string): boolean {
  return retryableOperations.has(operation);
}
