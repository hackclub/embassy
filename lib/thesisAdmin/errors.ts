export type ErrorCode =
  | "invalid"
  | "unauthorized"
  | "bad_signature"
  | "stale_timestamp"
  | "replayed"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "idempotency_conflict"
  | "in_progress"
  | "unsupported"
  | "rate_limited"
  | "internal";

const statusByCode: Record<ErrorCode, number> = {
  invalid: 400,
  unauthorized: 401,
  bad_signature: 401,
  stale_timestamp: 401,
  replayed: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  idempotency_conflict: 409,
  in_progress: 409,
  unsupported: 422,
  rate_limited: 429,
  internal: 500,
};

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly field: string | undefined;
  readonly headers: Record<string, string>;

  constructor(
    code: ErrorCode,
    message: string,
    field?: string,
    headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.field = field;
    this.headers = headers;
  }

  get status(): number {
    return statusByCode[this.code];
  }
}

export const invalid = (message: string, field?: string) =>
  new ApiError("invalid", message, field);
export const unauthorized = (
  message = "Missing or malformed signature headers.",
) => new ApiError("unauthorized", message);
export const forbidden = (message = "This role cannot do that.") =>
  new ApiError("forbidden", message);
export const notFound = (message = "Not found.") =>
  new ApiError("not_found", message);
export const conflict = (message: string) => new ApiError("conflict", message);
export const unsupported = (
  message = "This module or action is not supported.",
) => new ApiError("unsupported", message);

export const jsonHeaders = {
  "content-type": "application/json",
  "cache-control": "no-store",
};

export function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...jsonHeaders, ...headers },
  });
}

export function errorBody(error: ApiError) {
  return {
    error: {
      code: error.code,
      message: error.message,
      ...(error.field ? { field: error.field } : {}),
    },
  };
}

export function errorResponse(error: ApiError): Response {
  return jsonResponse(error.status, errorBody(error), error.headers);
}

const nothingWrittenErrors = new WeakSet<object>();

export function markNothingWritten<T extends object>(error: T): T {
  nothingWrittenErrors.add(error);
  return error;
}

export function isNothingWritten(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    nothingWrittenErrors.has(error)
  );
}
