import { createHmac } from "node:crypto";
import { Ari, type AriOptions } from "@hackclub/ari";

type AriFetch = NonNullable<AriOptions["fetch"]>;

export function isThesisEnabled(): boolean {
  return (
    (process.env.FEATURE_THESIS ?? "").trim().toLowerCase() === "true" &&
    Boolean(process.env.THESIS_URL) &&
    Boolean(process.env.THESIS_PROGRAM_ID) &&
    Boolean(process.env.THESIS_SIGNING_SECRET) &&
    Boolean(process.env.THESIS_WEBHOOK_SECRET)
  );
}

export function signThesisBody(
  secret: string,
  timestamp: number,
  body: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
}

// the sdk signs the body alone; thesis needs ts.body, and a retry with the same signature is a replay
export function timestampedFetch(
  secret: string,
  baseFetch: AriFetch = (input, init) => fetch(input, init),
  now: () => number = () => Math.floor(Date.now() / 1000),
): AriFetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    if (headers.has("x-ari-signature") && typeof init?.body === "string") {
      const timestamp = now();
      headers.set("x-ari-timestamp", String(timestamp));
      headers.set(
        "x-ari-signature",
        signThesisBody(secret, timestamp, init.body),
      );
    }
    return baseFetch(input, { ...init, headers });
  };
}

export function getThesisClient(): Ari | null {
  if (!isThesisEnabled()) return null;
  return new Ari({
    programId: process.env.THESIS_PROGRAM_ID!,
    signingSecret: process.env.THESIS_SIGNING_SECRET!,
    baseUrl: process.env.THESIS_URL!,
    fetch: timestampedFetch(process.env.THESIS_SIGNING_SECRET!),
  });
}
