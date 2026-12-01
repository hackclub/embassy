"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { resolveSlackEmojiAction } from "@/app/actions/slack-emoji";
import type { SlackEmojiResolution } from "@/lib/slack-emoji";
import {
  emojiShortcodePattern,
  emojiShortcodesInText,
} from "@/lib/slack-shortcodes";

const resolvedEmoji = new Map<string, SlackEmojiResolution>();
let inFlight: Promise<void> | null = null;

async function resolveMissing(names: string[]): Promise<void> {
  const missing = names.filter((name) => !resolvedEmoji.has(name));
  if (missing.length === 0) return;

  if (inFlight) {
    await inFlight;
    return resolveMissing(names);
  }

  inFlight = resolveSlackEmojiAction(missing)
    .then((emoji) => {
      for (const [name, resolution] of Object.entries(emoji)) {
        resolvedEmoji.set(name, resolution);
      }
    })
    .catch(() => {})
    .finally(() => {
      inFlight = null;
    });
  await inFlight;
}

export default function SlackEmojiText({ text }: { text: string }) {
  const names = useMemo(() => emojiShortcodesInText(text), [text]);
  const namesKey = names.join(",");
  const [resolved, setResolved] = useState<
    Record<string, SlackEmojiResolution>
  >({});
  const [failed, setFailed] = useState<Record<string, true>>({});

  useEffect(() => {
    if (!namesKey) return;
    let cancelled = false;
    const current = namesKey.split(",");

    function apply() {
      const next: Record<string, SlackEmojiResolution> = {};
      for (const name of current) {
        const resolution = resolvedEmoji.get(name);
        if (resolution) next[name] = resolution;
      }
      if (Object.keys(next).length === 0) return;
      setResolved((previous) => ({ ...previous, ...next }));
    }

    apply();
    resolveMissing(current).then(() => {
      if (!cancelled) apply();
    });
    return () => {
      cancelled = true;
    };
  }, [namesKey]);

  function markFailed(name: string) {
    setFailed((previous) => (previous[name] ? previous : { ...previous, [name]: true }));
  }

  return <>{renderParts(text, resolved, failed, markFailed)}</>;
}

function renderParts(
  text: string,
  resolved: Record<string, SlackEmojiResolution>,
  failed: Record<string, true>,
  markFailed: (name: string) => void,
): ReactNode[] {
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(emojiShortcodePattern)) {
    const index = match.index ?? 0;
    const code = match[0];
    const name = match[1]?.toLowerCase();
    if (!name) continue;

    if (index > cursor) parts.push(text.slice(cursor, index));
    const emoji = failed[name] ? undefined : resolved[name];
    if (emoji?.imageUrl) {
      parts.push(
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${index}-${name}`}
          src={emoji.imageUrl}
          alt={code}
          title={code}
          className="inline-block size-[1.15em] align-[-0.18em] object-contain"
          loading="lazy"
          onError={() => markFailed(name)}
        />,
      );
    } else if (emoji?.unicode) {
      parts.push(emoji.unicode);
    } else {
      parts.push(code);
    }
    cursor = index + code.length;
  }

  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
