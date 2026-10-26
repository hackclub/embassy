import { parseBroadcastMentions, type SlackBlock } from "@/lib/slack";

export type TextSegment =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] };

const listLinePattern = /^[ \t]*[-*•]\s+(.+)$/;
const continuationPattern = /^[ \t]+\S/;
const inlinePattern =
  /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|__[^_\n]+__|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`|<https?:\/\/[^|>\s]+\|[^>\n]+>|<https?:\/\/[^>\s]+>|<!here>|<!channel>|<!everyone>)/g;

// slack mrkdwn has no list syntax, so bullet lines only render when they are
// sent as rich_text blocks. paragraphs stay sections to keep mrkdwn working.
export function textToSlackBlocks(text: string): SlackBlock[] {
  const segments = parseTextSegments(text);
  if (!segments.some((segment) => segment.kind === "list")) return [];

  return segments.map((segment) => {
    if (segment.kind === "paragraph") {
      return {
        type: "section",
        text: { type: "mrkdwn", text: segment.text },
      };
    }
    return {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_list",
          style: "bullet",
          indent: 0,
          elements: segment.items.map((item) => ({
            type: "rich_text_section",
            elements: inlineElements(item),
          })),
        },
      ],
    };
  });
}

export function parseTextSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];

  function flushParagraph() {
    const joined = paragraph.join("\n").trim();
    if (joined) segments.push({ kind: "paragraph", text: joined });
    paragraph = [];
  }

  function flushList() {
    if (items.length > 0) segments.push({ kind: "list", items });
    items = [];
  }

  for (const line of text.split("\n")) {
    const bullet = listLinePattern.exec(line);
    if (bullet?.[1]) {
      flushParagraph();
      items.push(bullet[1].trimEnd());
      continue;
    }
    if (items.length > 0 && continuationPattern.test(line)) {
      items[items.length - 1] += `\n${line.trim()}`;
      continue;
    }
    flushList();
    if (line.trim()) paragraph.push(line.trimEnd());
    else flushParagraph();
  }

  flushList();
  flushParagraph();
  return segments;
}

function inlineElements(text: string): Array<Record<string, unknown>> {
  const normalized = parseBroadcastMentions(text);
  const elements: Array<Record<string, unknown>> = [];
  let cursor = 0;

  for (const match of normalized.matchAll(inlinePattern)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > cursor) {
      elements.push({ type: "text", text: normalized.slice(cursor, index) });
    }
    elements.push(inlineElement(token));
    cursor = index + token.length;
  }

  if (cursor < normalized.length) {
    elements.push({ type: "text", text: normalized.slice(cursor) });
  }
  if (elements.length === 0) elements.push({ type: "text", text: normalized });
  return elements;
}

function inlineElement(token: string): Record<string, unknown> {
  if (token === "<!here>") return { type: "broadcast", range: "here" };
  if (token === "<!channel>") return { type: "broadcast", range: "channel" };
  if (token === "<!everyone>") return { type: "broadcast", range: "everyone" };

  const link = /^<(https?:\/\/[^|>\s]+)(?:\|([^>\n]+))?>$/.exec(token);
  if (link) {
    const url = link[1]!;
    return { type: "link", url, text: link[2] ?? url };
  }

  if (token.startsWith("**") && token.endsWith("**")) {
    return styledText(token.slice(2, -2), "bold");
  }
  if (token.startsWith("__") && token.endsWith("__")) {
    return styledText(token.slice(2, -2), "italic");
  }
  if (token.startsWith("`") && token.endsWith("`")) {
    return styledText(token.slice(1, -1), "code");
  }

  const style =
    token.startsWith("~") && token.endsWith("~")
      ? "strike"
      : token.startsWith("_") && token.endsWith("_")
        ? "italic"
        : "bold";
  return styledText(token.slice(1, -1), style);
}

function styledText(
  text: string,
  style: "bold" | "italic" | "strike" | "code",
): Record<string, unknown> {
  return { type: "text", text, style: { [style]: true } };
}
