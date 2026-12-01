"use server";

import { requireRole } from "@/lib/guards";
import {
  resolveSlackEmoji,
  type SlackEmojiResolution,
} from "@/lib/slack-emoji";

const maxEmojiNames = 100;
const emojiNamePattern = /^[a-z0-9_+-]{1,100}$/;

export async function resolveSlackEmojiAction(
  names: string[],
): Promise<Record<string, SlackEmojiResolution>> {
  await requireRole("ADMIN");
  if (!Array.isArray(names)) return {};

  const unique = [
    ...new Set(
      names
        .filter((name): name is string => typeof name === "string")
        .map((name) => name.trim().toLowerCase())
        .filter((name) => emojiNamePattern.test(name)),
    ),
  ].slice(0, maxEmojiNames);
  if (unique.length === 0) return {};

  return resolveSlackEmoji(unique);
}
