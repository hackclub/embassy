// Server-only: outbound HTTP policy (deadline + body cap) in one place.
//
// Every third-party call used to go out with no `signal`, so a hung peer held a
// request handler — and the Vercel function slot behind it — until undici's
// ~300s headersTimeout. Route every outbound fetch through `fetchWithTimeout`
// and every inbound body through `readBodyWithLimit` so the deadline and the
// allocation bound are one decision rather than a per-call-site guess.

/** Ceiling for a data read: longer than any healthy third party needs. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/** OAuth token exchange and refresh; the caller is a browser redirect. */
export const AUTH_TIMEOUT_MS = 5_000;

export class HttpTimeoutError extends Error {
  readonly url: string;
  readonly timeoutMs: number;

  constructor(url: string, timeoutMs: number) {
    super(`Request to ${url} timed out after ${timeoutMs}ms`);
    this.name = "HttpTimeoutError";
    this.url = url;
    this.timeoutMs = timeoutMs;
  }
}

/** Thrown when a body exceeds the caller's cap; callers map it to 413. */
export class BodyTooLargeError extends Error {
  readonly maxBytes: number;

  constructor(maxBytes: number) {
    super(`Request body exceeds ${maxBytes} bytes`);
    this.name = "BodyTooLargeError";
    this.maxBytes = maxBytes;
  }
}

/**
 * URL for error messages. A caller-supplied signal abort must surface as itself,
 * so the log line has to say which request actually hung.
 */
function describeUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export type FetchWithTimeoutInit = RequestInit & {
  /** Overrides {@link DEFAULT_TIMEOUT_MS}; use {@link AUTH_TIMEOUT_MS} for token exchanges. */
  timeoutMs?: number;
};

/**
 * `fetch` with a hard deadline. A caller-supplied `signal` is combined with the
 * timeout rather than replaced, so an outer abort still cancels the request, and
 * an abort raises {@link HttpTimeoutError} instead of a bare DOMException so
 * callers can tell "the peer hung" from "the caller cancelled".
 */
export async function fetchWithTimeout(
  input: string | URL | Request,
  init: FetchWithTimeoutInit = {},
): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal, ...rest } = init;
  const url = describeUrl(input);
  const deadline = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    return await fetch(input, { ...rest, signal: combined });
  } catch (error) {
    if (deadline.aborted) throw new HttpTimeoutError(url, timeoutMs);
    throw error;
  }
}

/**
 * Buffer a request body, refusing to grow past `maxBytes`.
 *
 * Next.js route handlers have no `bodySizeLimit` (`serverActions.bodySizeLimit`
 * does not apply), so an unauthenticated `await request.arrayBuffer()` is an
 * unbounded allocation. A declared `content-length` over the cap is refused
 * without reading at all; otherwise the stream is counted chunk by chunk and
 * the reader is cancelled the instant the cap is passed, so a body that lies
 * about its length still never costs more than the cap.
 */
export async function readBodyWithLimit(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    throw new BodyTooLargeError(maxBytes);
  }
  // A bodyless request (POST with no payload) is legitimately empty, not
  // malformed. Return an empty buffer so callers can decode unconditionally
  // and let their own schema validation produce the 400.
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (value.byteLength > maxBytes - size) throw new BodyTooLargeError(maxBytes);
      chunks.push(value);
      size += value.byteLength;
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}