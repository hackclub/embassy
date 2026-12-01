import { after } from "next/server";
import { BodyTooLargeError, readBodyWithLimit } from "@/lib/http";
import { createLogger } from "@/lib/logger";
import { slackOutreachFlagOn } from "@/lib/slack-outreach";
import {
  handleBlockAction,
  parseBlockActions,
  verifySlackSignature,
} from "@/lib/slack-interactivity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxBodyBytes = 100 * 1024;
const interactivityLog = createLogger({ component: "slack-interactivity-route" });

function urlVerificationChallenge(body: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;

  const { type, challenge } = parsed as { type?: unknown; challenge?: unknown };
  if (type !== "url_verification" || typeof challenge !== "string" || !challenge) return null;
  return challenge;
}

export async function POST(request: Request): Promise<Response> {
  if (!slackOutreachFlagOn()) return new Response(null, { status: 503 });

  const secret = process.env.SLACK_SIGNING_SECRET?.trim();
  if (!secret) return new Response(null, { status: 503 });

  let raw: Uint8Array;
  try {
    raw = await readBodyWithLimit(request, maxBodyBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return new Response(null, { status: 503 });
    throw error;
  }

  const body = new TextDecoder().decode(raw);
  const timestamp = request.headers.get("x-slack-request-timestamp") ?? "";
  const signature = request.headers.get("x-slack-signature") ?? "";

  if (!verifySlackSignature({ secret, timestamp, signature, body })) {
    interactivityLog.warn(
      { hasTimestamp: timestamp.length > 0, hasSignature: signature.length > 0 },
      "rejected a Slack request with an invalid signature",
    );
    return new Response(null, { status: 401 });
  }

  const challenge = urlVerificationChallenge(body);
  if (challenge) return new Response(challenge, { status: 200 });

  const action = parseBlockActions(body);
  if (action) {
    after(async () => {
      try {
        await handleBlockAction(action);
      } catch (error) {
        interactivityLog.error(
          { err: error instanceof Error ? error.message : String(error) },
          "handling a Slack action failed",
        );
      }
    });
  }

  return new Response(null, { status: 200 });
}
