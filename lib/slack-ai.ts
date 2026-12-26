import { z } from "zod";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { callSlack } from "@/lib/slack-api";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { toSlackMarkdown } from "@/lib/slack-markdown";
import {
  parseStampGrant,
  stampGrantDeps,
  stampGrantReply,
} from "@/lib/slackStampGrant";
import {
  parseProjectReturn,
  projectReturnDeps,
  projectReturnReply,
} from "@/lib/slackProjectReturn";
import { recordReturnMessage } from "@/lib/services/project-return.service";
import {
  parseStreakFreezeGrant,
  streakFreezeDeps,
  streakFreezeGrantDeps,
  streakFreezeGrantReply,
  streakFreezeReply,
  streakFreezeTarget,
} from "@/lib/slackStreakFreeze";
import { callHackClubAi } from "@/lib/slackBot/aiClient";
import { answerSlackQuestion } from "@/lib/slackBot/answer";
import { distressReply, soundsDistressed } from "@/lib/slackBot/safety";
import { defuseBroadcasts } from "@/lib/slackBot/sanitize";
import { loadThread } from "@/lib/slackBot/thread";
import { createToolRunner, offeredTools } from "@/lib/slackBot/tools";
import type { SlackAiDeps } from "@/lib/slackBot/types";

export { slackAiModel } from "@/lib/slackBot/aiClient";
export { answerSlackQuestion } from "@/lib/slackBot/answer";
export { slackAiSystemPrompt } from "@/lib/slackBot/prompt";
export type { ChatTurn, SlackAiDeps } from "@/lib/slackBot/types";

const slackAiLog = createLogger({ component: "slack-ai" });

const maxInputChars = 12_000;

export interface SlackAiEvent {
  eventId: string;
  userId: string;
  channel: string;
  text: string;
  ts: string;
  threadTs?: string;
  mentions?: string[];
  isDm?: boolean;
  botUserId?: string;
}

export function isSlackAiEnabled(): boolean {
  return (
    process.env.FEATURE_SLACK_AI?.trim().toLowerCase() === "true" &&
    Boolean(process.env.HACKCLUB_AI_API_KEY?.trim()) &&
    Boolean(process.env.SLACK_BOT_TOKEN?.trim()) &&
    Boolean(process.env.SLACK_SIGNING_SECRET?.trim())
  );
}

const eventSchema = z
  .object({
    type: z.enum(["message", "app_mention"]),
    user: z.string().min(1),
    text: z.string(),
    ts: z.string().min(1),
    channel: z.string().min(1),
    channel_type: z.string().optional(),
    thread_ts: z.string().optional(),
    subtype: z.string().optional(),
    bot_id: z.string().optional(),
  })
  .passthrough();

const envelopeSchema = z
  .object({
    type: z.literal("event_callback"),
    event_id: z.string().min(1),
    event: z.unknown(),
    authorizations: z
      .array(z.object({ user_id: z.string().optional() }).passthrough())
      .optional(),
  })
  .passthrough();

export function parseSlackChallenge(body: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const { type, challenge } = parsed as { type?: unknown; challenge?: unknown };
  if (
    type !== "url_verification" ||
    typeof challenge !== "string" ||
    !challenge
  )
    return null;
  return challenge;
}

export function parseSlackAiEvent(body: unknown): SlackAiEvent | null {
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) return null;

  const event = eventSchema.safeParse(envelope.data.event);
  if (!event.success) return null;
  if (event.data.bot_id || event.data.subtype) return null;
  if (event.data.type === "message" && event.data.channel_type !== "im")
    return null;

  const text = event.data.text
    .replace(/^(?:\s*<@[A-Z0-9]+>)+\s*/, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxInputChars);
  const botUserIds =
    envelope.data.authorizations?.map((entry) => entry.user_id) ?? [];
  const botUserId = botUserIds.find(Boolean);
  const mentions = mentionedUsers(
    event.data.text,
    botUserIds,
    event.data.type === "app_mention",
  );
  if (!text && mentions.length === 0) return null;

  const eventTs = event.data.ts;
  const threadTs = event.data.thread_ts;
  return {
    eventId: envelope.data.event_id,
    userId: event.data.user,
    channel: event.data.channel,
    text,
    ts: eventTs,
    ...(threadTs && threadTs !== eventTs ? { threadTs } : {}),
    ...(mentions.length > 0 ? { mentions } : {}),
    // only a signed message.im event counts as a direct message
    ...(event.data.type === "message" && event.data.channel_type === "im"
      ? { isDm: true }
      : {}),
    ...(botUserId ? { botUserId } : {}),
  };
}

function mentionedUsers(
  rawText: string,
  botUserIds: (string | undefined)[],
  isAppMention: boolean,
): string[] {
  const found = [...rawText.matchAll(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g)].map(
    (match) => match[1] ?? "",
  );
  const known = botUserIds.filter(Boolean);
  // without authorizations, an app mention's first tag is the bot itself
  const others =
    known.length > 0
      ? found.filter((userId) => !known.includes(userId))
      : isAppMention
        ? found.slice(1)
        : found;
  return [...new Set(others)];
}

async function postText(
  token: string,
  event: SlackAiEvent,
  text: string,
): Promise<void> {
  await callSlack(token, "chat.postMessage", {
    channel: event.channel,
    thread_ts: event.threadTs ?? event.ts,
    text,
    unfurl_links: false,
    unfurl_media: false,
  });
}

// for the deterministic routers, whose replies can carry a slack display name
async function postReply(
  token: string,
  event: SlackAiEvent,
  text: string,
): Promise<void> {
  await postText(token, event, defuseBroadcasts(toSlackMarkdown(text)));
}

async function handleProjectReturn(
  token: string,
  event: SlackAiEvent,
  request: NonNullable<ReturnType<typeof parseProjectReturn>>,
): Promise<void> {
  const reply = await projectReturnReply(
    { ...request, senderSlackId: event.userId, channel: event.channel },
    projectReturnDeps,
  ).catch((error) => {
    slackAiLog.error(
      { err: error instanceof Error ? error.message : String(error) },
      "returning a project failed",
    );
    return {
      kind: "text" as const,
      text: "Something went wrong while returning that. Try again.",
    };
  });
  if (reply.kind === "text") {
    await postReply(token, event, reply.text);
    return;
  }
  const posted = await callSlack(token, "chat.postMessage", {
    channel: event.channel,
    thread_ts: event.threadTs ?? event.ts,
    text: reply.text,
    blocks: reply.blocks,
    unfurl_links: false,
    unfurl_media: false,
  });
  if (typeof posted.ts === "string") {
    await recordReturnMessage(reply.requestId, posted.ts).catch(
      () => undefined,
    );
  }
}

export async function handleSlackAiEvent(
  event: SlackAiEvent,
  deps?: Partial<SlackAiDeps>,
): Promise<void> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token) return;

  try {
    const claimed = await prisma.slackAiEvent.createMany({
      data: [{ id: event.eventId }],
      skipDuplicates: true,
    });
    if (claimed.count === 0) return;
  } catch (error) {
    slackAiLog.error(
      { err: error instanceof Error ? error.message : String(error) },
      "could not record the Slack AI event",
    );
    return;
  }

  if (soundsDistressed(event.text)) {
    await postReply(token, event, distressReply);
    return;
  }

  const stampGrant = parseStampGrant(event);
  if (stampGrant) {
    const reply = await stampGrantReply(
      {
        ...stampGrant,
        senderSlackId: event.userId,
        channel: event.channel,
        ts: event.ts,
      },
      stampGrantDeps,
    ).catch((error) => {
      slackAiLog.error(
        { err: error instanceof Error ? error.message : String(error) },
        "granting stamps failed",
      );
      return "Something went wrong while granting that. Try again.";
    });
    await postReply(token, event, reply);
    return;
  }

  const freezeGrant = parseStreakFreezeGrant(event);
  if (freezeGrant) {
    const reply = await streakFreezeGrantReply(
      {
        ...freezeGrant,
        senderSlackId: event.userId,
        channel: event.channel,
        ts: event.ts,
      },
      streakFreezeGrantDeps,
    ).catch((error) => {
      slackAiLog.error(
        { err: error instanceof Error ? error.message : String(error) },
        "granting streak freezes failed",
      );
      return "Something went wrong while granting that. Try again.";
    });
    await postReply(token, event, reply);
    return;
  }

  const freezeTarget = streakFreezeTarget(event);
  if (freezeTarget) {
    const reply = await streakFreezeReply(
      { senderSlackId: event.userId, targetSlackId: freezeTarget },
      streakFreezeDeps,
    ).catch((error) => {
      slackAiLog.error(
        { err: error instanceof Error ? error.message : String(error) },
        "looking up a streak freeze count failed",
      );
      return "Something went wrong while fetching that. Try again.";
    });
    await postReply(token, event, reply);
    return;
  }

  const projectReturn = parseProjectReturn(event);
  if (projectReturn) {
    await handleProjectReturn(token, event, projectReturn);
    return;
  }

  try {
    const sender = { userId: event.userId, isDm: event.isDm };
    const [history, tools, displayName] = await Promise.all([
      loadThread(token, event),
      offeredTools(sender),
      (deps?.displayName ?? fetchSlackDisplayName)(event.userId).catch(
        () => null,
      ),
    ]);
    const answer = await answerSlackQuestion({
      question: event.text,
      history,
      isDm: event.isDm,
      tools,
      requester: { slackId: event.userId, displayName },
      deps: {
        complete: deps?.complete ?? callHackClubAi,
        runTool: createToolRunner(token, sender, deps?.runTool),
      },
    });
    // already sanitised; router replies below keep their own mentions
    await postText(token, event, answer);
  } catch (error) {
    slackAiLog.error(
      { err: error instanceof Error ? error.message : String(error) },
      "answering a Slack AI question failed",
    );
    await postReply(
      token,
      event,
      "Something went wrong while fetching that. Try again.",
    );
  }
}
