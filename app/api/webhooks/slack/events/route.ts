import { after } from "next/server";
import { BodyTooLargeError, readBodyWithLimit } from "@/lib/http";
import { createLogger } from "@/lib/logger";
import {
  handleSlackAiEvent,
  isSlackAiEnabled,
  parseSlackAiEvent,
  parseSlackChallenge,
} from "@/lib/slack-ai";
import { verifySlackSignature } from "@/lib/slack-interactivity";
import {
  parseMemberLeftEvent,
  recordChannelLeaves,
} from "@/lib/services/slackChannelLeave.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const maxBodyBytes = 100 * 1024;
const eventsLog = createLogger({ component: "slack-events-route" });

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.SLACK_SIGNING_SECRET?.trim();
  if (!secret) return new Response(null, { status: 503 });

  let raw: Uint8Array;
  try {
    raw = await readBodyWithLimit(request, maxBodyBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError)
      return new Response(null, { status: 503 });
    throw error;
  }

  const body = new TextDecoder().decode(raw);
  const timestamp = request.headers.get("x-slack-request-timestamp") ?? "";
  const signature = request.headers.get("x-slack-signature") ?? "";

  if (!verifySlackSignature({ secret, timestamp, signature, body })) {
    eventsLog.warn(
      {
        hasTimestamp: timestamp.length > 0,
        hasSignature: signature.length > 0,
      },
      "rejected a Slack event with an invalid signature",
    );
    return new Response(null, { status: 401 });
  }

  const challenge = parseSlackChallenge(body);
  if (challenge) return new Response(challenge, { status: 200 });

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return new Response(null, { status: 200 });
  }

  const leave = parseMemberLeftEvent(parsed);
  if (leave) {
    // slack retries a non-2xx, and the insert is idempotent
    try {
      await recordChannelLeaves([leave]);
    } catch (error) {
      eventsLog.error(
        { err: error instanceof Error ? error.message : String(error) },
        "recording a channel leave failed",
      );
      return new Response(null, { status: 500 });
    }
    return new Response(null, { status: 200 });
  }

  if (!isSlackAiEnabled()) return new Response(null, { status: 200 });

  const event = parseSlackAiEvent(parsed);
  if (!event) return new Response(null, { status: 200 });

  after(async () => {
    try {
      await handleSlackAiEvent(event);
    } catch (error) {
      eventsLog.error(
        { err: error instanceof Error ? error.message : String(error) },
        "handling a Slack AI event failed",
      );
    }
  });

  return new Response(null, { status: 200 });
}
