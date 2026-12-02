import { Ari, AriApiError } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

type ShipPayload = Parameters<Ari["ships"]["create"]>[0];

const thesisLog = createLogger({ component: "thesis" });

export const thesisRemovalPhases: ReadonlySet<string> = new Set([
  "fraud_review",
  "second_pass",
  "approved",
]);

export function isThesisEnabled(): boolean {
  return (
    (process.env.FEATURE_THESIS ?? "").trim().toLowerCase() === "true" &&
    Boolean(process.env.THESIS_URL) &&
    Boolean(process.env.THESIS_PROGRAM_ID) &&
    Boolean(process.env.THESIS_SIGNING_SECRET)
  );
}

let cachedClient: Ari | null = null;

export function getThesisClient(): Ari | null {
  if (!isThesisEnabled()) return null;
  if (!cachedClient) {
    cachedClient = new Ari({
      programId: process.env.THESIS_PROGRAM_ID!,
      signingSecret: process.env.THESIS_SIGNING_SECRET!,
      baseUrl: process.env.THESIS_URL!,
    });
  }
  return cachedClient;
}

function describeFailure(error: unknown): string {
  if (error instanceof AriApiError) {
    return `Thesis rejected this ship: ${error.code} (HTTP ${error.status}).`.slice(0, 300);
  }
  return error instanceof Error ? error.message.slice(0, 300) : "Couldn't reach Thesis.";
}

// never throws: the ari path must not notice thesis at all
export async function mirrorSubmissionToThesis(
  submissionId: string,
  payload: ShipPayload,
): Promise<void> {
  const client = getThesisClient();
  if (!client) return;
  try {
    await client.ships.create(payload);
    await recordSent(submissionId);
  } catch (error) {
    if (error instanceof AriApiError && error.code === "already_queued") {
      await recordSent(submissionId);
      return;
    }
    await recordError(submissionId, describeFailure(error));
  }
}

async function recordSent(submissionId: string): Promise<void> {
  try {
    await prisma.submission.update({
      where: { id: submissionId },
      data: { thesisSentAt: new Date(), thesisError: null, thesisRemovedAt: null },
    });
  } catch (error) {
    thesisLog.warn({ submissionId, error: describeFailure(error) }, "thesis state not recorded");
  }
}

async function recordError(submissionId: string, message: string): Promise<void> {
  thesisLog.warn({ submissionId, error: message }, "thesis mirror failed");
  try {
    await prisma.submission.update({
      where: { id: submissionId },
      data: { thesisError: message },
    });
  } catch (error) {
    thesisLog.warn({ submissionId, error: describeFailure(error) }, "thesis error not recorded");
  }
}

// idempotent and never throws; not_queued means thesis already decided or dropped it
export async function withdrawSubmissionFromThesis(submissionId: string): Promise<void> {
  const client = getThesisClient();
  if (!client) return;
  try {
    const row = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: { thesisSentAt: true, thesisError: true, thesisRemovedAt: true },
    });
    // a failed send may still have reached thesis, so it is withdrawn too
    if (!row || (!row.thesisSentAt && !row.thesisError) || row.thesisRemovedAt) return;
    try {
      await client.ships.withdraw(submissionId);
    } catch (error) {
      const gone = error instanceof AriApiError && (error.code === "not_queued" || error.code === "not_found");
      if (!gone) throw error;
    }
    await prisma.submission.update({
      where: { id: submissionId },
      data: { thesisRemovedAt: new Date(), thesisError: null },
    });
  } catch (error) {
    await recordError(submissionId, describeFailure(error));
  }
}
