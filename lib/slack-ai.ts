// router, thread loading and prompt live together; split when the grant routers move out
import { z } from "zod";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { callSlack, callSlackForm } from "@/lib/slack-api";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { createSlackTools } from "@/lib/slack-ai-tools";
import { createEmbassyTools } from "@/lib/slack-ai-embassy";
import { parseStampGrant, stampGrantDeps, stampGrantReply } from "@/lib/slackStampGrant";
import { parseProjectReturn, projectReturnDeps, projectReturnReply } from "@/lib/slackProjectReturn";
import { recordReturnMessage } from "@/lib/services/project-return.service";
import { toSlackMarkdown } from "@/lib/slack-markdown";
import {
  parseStreakFreezeGrant,
  streakFreezeDeps,
  streakFreezeGrantDeps,
  streakFreezeGrantReply,
  streakFreezeReply,
  streakFreezeTarget,
} from "@/lib/slackStreakFreeze";

const slackAiLog = createLogger({ component: "slack-ai" });

const aiBaseUrl = "https://ai.hackclub.com/proxy/v1/chat/completions";
const defaultModel = "anthropic/claude-sonnet-5.5";
const maxInputChars = 4000;
const maxReplyChars = 3500;
const maxHistoryTurns = 8;
const maxToolSteps = 4;
const aiTimeoutMs = 60_000;

export type ChatTurn = {
  role: "system" | "user" | "assistant";
  content: string;
};

export interface SlackAiEvent {
  eventId: string;
  userId: string;
  channel: string;
  text: string;
  ts: string;
  threadTs?: string;
  mentions?: string[];
}

export function slackAiModel(): string {
  return process.env.HACKCLUB_AI_MODEL?.trim() || defaultModel;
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
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxInputChars);
  const mentions = mentionedUsers(
    event.data.text,
    envelope.data.authorizations?.map((entry) => entry.user_id) ?? [],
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

export type AssistantAction =
  | { kind: "answer"; text: string }
  | { kind: "tool"; tool: string; args: Record<string, unknown> };

export function parseAssistantAction(raw: string): AssistantAction | null {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const record = parsed as Record<string, unknown>;
  if (typeof record.answer === "string" && record.answer.trim()) {
    return { kind: "answer", text: record.answer };
  }
  if (typeof record.tool === "string" && record.tool.trim()) {
    const args =
      record.args &&
      typeof record.args === "object" &&
      !Array.isArray(record.args)
        ? (record.args as Record<string, unknown>)
        : {};
    return { kind: "tool", tool: record.tool.trim(), args };
  }
  return null;
}

export function slackAiSystemPrompt(): string {
  const today = new Date().toISOString().slice(0, 10);
  return [
    "You are the Slack assistant for Embassy, Hack Club's YSWS program, available to everyone in the workspace.",
    "Chat normally for general questions. For live Slack or Embassy data, answer only from tool results. Never invent counts, names, channels or messages.",
    'Reply with exactly one JSON object: {"tool":"<name>","args":{...}} to fetch data,',
    'or {"answer":"<text>"} when you are done. No prose outside the JSON.',
    "",
    "Tools:",
    "- slack_list_channels {} lists channels the bot can see.",
    '- slack_channel_stats {"channel":"#name or ID","days":7} returns message counts, active users and top posters.',
    '- slack_channel_history {"channel":"#name or ID","days":7,"limit":30} returns recent messages.',
    '- slack_channel_members {"channel":"#name or ID"} returns member ids and display names.',
    '- slack_user_info {"user":"U123"} returns one profile.',
    "- embassy_queue_stats {} returns project submissions waiting for review, plus counts by status.",
    "",
    "Rules:",
    "- Tools require Embassy superadmin access. If access is refused, explain that restriction and continue without tools.",
    "- You are told who is asking in a line starting with 'Requester:'. Address them by that Slack name or mention; never say you cannot see who sent the message.",
    "- Granting stamps and streak freezes is handled by Embassy directly, before you answer, and only for superadmins. Never claim you cannot grant them or that your tools only read data. If someone asks for a grant, tell them to phrase it like \"give @user 3 stamps\", \"give me 1 stamp\" or \"give @user 2 streak freezes\" and do not grant anything yourself.",
    "- Returning a project to its maker is handled by Embassy directly, before you answer, and only for superadmins (\"return <project name>\"). Never tell makers they can return their own project; if one asks, say staff can return it for them.",
    "- Refer to people only by their Slack display name or a <@USERID> mention. Never use or guess anyone's real or legal name.",
    "- Use at most four tool calls, then answer.",
    "- Prefer slack_channel_stats when the question is about numbers.",
    "- If a tool returns an error, explain it briefly instead of retrying the same call.",
    "- Write the answer in Slack mrkdwn, under 2500 characters.",
    "- Slack mrkdwn uses *single asterisks* for bold, not **double**.",
    "- Reply in the same language the question was asked in.",
    `- Today is ${today}.`,
  ].join("\n");
}

async function callHackClubAi(messages: ChatTurn[]): Promise<string> {
  const apiKey = process.env.HACKCLUB_AI_API_KEY?.trim();
  if (!apiKey) throw new Error("hackclub_ai_not_configured");

  const response = await fetch(aiBaseUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: slackAiModel(),
      messages,
      stream: false,
      temperature: 0.2,
      max_tokens: 2000,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(aiTimeoutMs),
  });

  if (!response.ok) throw new Error(`hackclub_ai_http_${response.status}`);

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim())
    throw new Error("hackclub_ai_empty");
  return content;
}

export interface SlackAiDeps {
  complete: (messages: ChatTurn[]) => Promise<string>;
  runTool: (tool: string, args: Record<string, unknown>) => Promise<unknown>;
  displayName?: (slackId: string) => Promise<string | null>;
}

function tidyAnswer(raw: string): string {
  const text = toSlackMarkdown(raw.trim());
  return text.length > maxReplyChars
    ? `${text.slice(0, maxReplyChars - 1)}…`
    : text;
}

function requesterLine(requester: { slackId: string; displayName: string | null }): string {
  const name = requester.displayName?.replace(/[\r\n]+/g, " ").slice(0, 80);
  return `Requester: ${name ? `${name} ` : ""}(<@${requester.slackId}>). This is who sent the current message.`;
}

export async function answerSlackQuestion(input: {
  question: string;
  history: ChatTurn[];
  deps: SlackAiDeps;
  requester?: { slackId: string; displayName: string | null };
}): Promise<string> {
  const messages: ChatTurn[] = [
    { role: "system", content: slackAiSystemPrompt() },
    ...(input.requester
      ? [{ role: "system" as const, content: requesterLine(input.requester) }]
      : []),
    ...input.history.slice(-maxHistoryTurns),
    { role: "user", content: input.question },
  ];

  for (let step = 0; step <= maxToolSteps; step += 1) {
    const raw = await input.deps.complete(messages);
    const action = parseAssistantAction(raw);
    if (!action) return tidyAnswer(raw);
    if (action.kind === "answer") return tidyAnswer(action.text);
    if (step === maxToolSteps) break;

    let result: unknown;
    try {
      result = await input.deps.runTool(action.tool, action.args);
    } catch (error) {
      result = {
        error: error instanceof Error ? error.message : "tool_failed",
      };
    }

    messages.push({ role: "assistant", content: raw });
    messages.push({
      role: "user",
      content: `Tool ${action.tool} returned:\n${JSON.stringify(result).slice(0, 6000)}`,
    });
  }

  return "I couldn't finish that look-up. Try a single channel and a shorter time range.";
}

async function loadThread(
  token: string,
  event: SlackAiEvent,
): Promise<ChatTurn[]> {
  if (!event.threadTs) return [];

  try {
    const payload = await callSlackForm(token, "conversations.replies", {
      channel: event.channel,
      ts: event.threadTs,
      limit: 15,
    });
    const rows = Array.isArray(payload.messages) ? payload.messages : [];
    const turns: ChatTurn[] = [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const message = row as Record<string, unknown>;
      if (message.ts === event.ts) continue;
      const content =
        typeof message.text === "string" ? message.text.slice(0, 2000) : "";
      if (!content) continue;
      // other people in the thread must not be able to speak as the sender
      if (!message.bot_id && message.user !== event.userId) continue;
      turns.push({ role: message.bot_id ? "assistant" : "user", content });
    }
    return turns;
  } catch (error) {
    slackAiLog.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "could not load the Slack thread",
    );
    return [];
  }
}

async function postReply(
  token: string,
  event: SlackAiEvent,
  text: string,
): Promise<void> {
  await callSlack(token, "chat.postMessage", {
    channel: event.channel,
    thread_ts: event.threadTs ?? event.ts,
    text: tidyAnswer(text),
    unfurl_links: false,
    unfurl_media: false,
  });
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
    await recordReturnMessage(reply.requestId, posted.ts).catch(() => undefined);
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

  const history = await loadThread(token, event);
  const tools = createSlackTools({ token });
  const embassy = createEmbassyTools({
    countsByStatus: async () => {
      const rows = await prisma.submission.groupBy({
        by: ["status"],
        _count: { _all: true },
      });
      return rows.map((row) => ({
        status: row.status,
        count: row._count._all,
      }));
    },
    oldestQueuedAt: async () => {
      const row = await prisma.submission.findFirst({
        where: { status: "SUBMITTED" },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      });
      return row?.createdAt ?? null;
    },
  });
  const runTool = async (tool: string, args: Record<string, unknown>) => {
    const user = await prisma.user.findUnique({
      where: { slackId: event.userId },
      select: { role: true },
    });
    if (user?.role !== "SUPERADMIN") {
      throw new Error("Tool access requires an Embassy superadmin.");
    }
    if (deps?.runTool) return deps.runTool(tool, args);
    return tool.startsWith("embassy_") ? embassy.run(tool) : tools.run(tool, args);
  };

  try {
    const displayName = await (deps?.displayName ?? fetchSlackDisplayName)(event.userId).catch(
      () => null,
    );
    const answer = await answerSlackQuestion({
      question: event.text,
      history,
      requester: { slackId: event.userId, displayName },
      deps: {
        complete: deps?.complete ?? callHackClubAi,
        runTool,
      },
    });
    await postReply(token, event, answer);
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
