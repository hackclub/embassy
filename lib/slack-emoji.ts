import { get as emojiUnicode } from "node-emoji";
import { callSlack, SlackApiError } from "@/lib/slack-api";
import { createLogger } from "@/lib/logger";

export type SlackEmojiResolution = { imageUrl?: string; unicode?: string };

const emojiLog = createLogger({ component: "slack-emoji" });
const emojiListTtlMs = 60 * 60 * 1000;
const emojiListFailureTtlMs = 60 * 1000;
// workspaces with tens of thousands of emoji take seconds to serve
const emojiListTimeoutMs = 30 * 1000;

const emojiListCache = new Map<
  string,
  { emoji: Record<string, string>; expiresAt: number }
>();
const emojiListFailures = new Map<string, number>();
const emojiListLoads = new Map<string, Promise<Record<string, string>>>();

function slackToken(): string | null {
  return process.env.SLACK_BOT_TOKEN?.trim() || null;
}

// callers that arrive while the list is loading share that one request. an old list is
// used straight away while the next one loads, since that takes seconds
async function loadCustomEmoji(token: string, now: number) {
  const cached = emojiListCache.get(token);
  if (cached && cached.expiresAt > now) return cached.emoji;
  let load = emojiListLoads.get(token);
  if (!load) {
    load = fetchCustomEmoji(token, now).finally(() => emojiListLoads.delete(token));
    emojiListLoads.set(token, load);
  }
  return cached ? cached.emoji : load;
}

async function fetchCustomEmoji(
  token: string,
  now: number,
): Promise<Record<string, string>> {
  const cached = emojiListCache.get(token);
  const failureExpiry = emojiListFailures.get(token);
  if (failureExpiry && failureExpiry > now) return cached?.emoji ?? {};

  try {
    const payload = await callSlack(token, "emoji.list", {}, emojiListTimeoutMs);
    const raw = payload.emoji;
    const emoji = Object.create(null) as Record<string, string>;
    if (raw && typeof raw === "object") {
      for (const [name, value] of Object.entries(
        raw as Record<string, unknown>,
      )) {
        if (typeof value === "string") emoji[name.toLowerCase()] = value;
      }
    }
    emojiListCache.set(token, { emoji, expiresAt: now + emojiListTtlMs });
    emojiListFailures.delete(token);
    return emoji;
  } catch (error) {
    emojiListFailures.set(token, now + emojiListFailureTtlMs);
    emojiLog.warn(
      { code: error instanceof SlackApiError ? error.code : "unknown" },
      "could not load custom emoji; previews fall back to shortcodes",
    );
    return cached?.emoji ?? {};
  }
}

// name to url or "alias:other". null when slack is off or the list could not be loaded
export async function slackCustomEmoji(
  token: string | null = slackToken(),
): Promise<Record<string, string> | null> {
  if (!token) return null;
  const emoji = await loadCustomEmoji(token, Date.now());
  return emojiListCache.has(token) ? emoji : null;
}

function resolveName(
  name: string,
  custom: Record<string, string>,
  seen: Set<string>,
): SlackEmojiResolution | null {
  if (seen.has(name)) return null;
  seen.add(name);

  const value = Object.hasOwn(custom, name) ? custom[name] : undefined;
  if (value?.startsWith("https://")) return { imageUrl: value };
  if (value?.startsWith("alias:")) {
    return resolveName(value.slice("alias:".length).toLowerCase(), custom, seen);
  }

  const unicode = emojiUnicode(name);
  return unicode ? { unicode } : null;
}

export async function resolveSlackEmoji(
  names: string[],
  token: string | null = slackToken(),
): Promise<Record<string, SlackEmojiResolution>> {
  const unique = [
    ...new Set(
      names.map((name) => name.trim().toLowerCase()).filter(Boolean),
    ),
  ];
  if (unique.length === 0) return {};

  const now = Date.now();
  const custom = token ? await loadCustomEmoji(token, now) : {};
  const resolved: Record<string, SlackEmojiResolution> = {};
  for (const name of unique) {
    const resolution = resolveName(name, custom, new Set());
    if (resolution) resolved[name] = resolution;
  }
  return resolved;
}
