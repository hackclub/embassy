import { z } from "zod";
import type { SlackBlock } from "@/lib/slack";

export const MAX_BLOCKS = 40;
export const linkButtonAction = "compose_link_";
const HEADER_MAX = 150;
const SECTION_MAX = 3000;
const BUTTON_LABEL_MAX = 75;
const BUTTONS_MAX = 10;
const CONTEXT_MAX = 2000;

const httpsUrl = z
  .string()
  .trim()
  .url("That is not a valid URL.")
  .refine((value) => value.startsWith("https://"), "Links must use https.");

export const builderButtonSchema = z.object({
  label: z.string().trim().min(1, "Give the button a label.").max(BUTTON_LABEL_MAX),
  url: httpsUrl,
  style: z.enum(["default", "primary", "danger"]),
});

export const builderBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("header"),
    text: z.string().trim().min(1, "The header is empty.").max(HEADER_MAX),
  }),
  z.object({
    kind: z.literal("section"),
    text: z.string().trim().min(1, "The section is empty.").max(SECTION_MAX),
  }),
  z.object({ kind: z.literal("divider") }),
  z.object({
    kind: z.literal("context"),
    text: z.string().trim().min(1, "The context line is empty.").max(CONTEXT_MAX),
  }),
  z.object({
    kind: z.literal("image"),
    imageUrl: httpsUrl,
    altText: z.string().trim().min(1, "Describe the image.").max(CONTEXT_MAX),
    title: z.string().trim().max(HEADER_MAX).optional(),
  }),
  z.object({
    kind: z.literal("actions"),
    buttons: z
      .array(builderButtonSchema)
      .min(1, "Add at least one button.")
      .max(BUTTONS_MAX, `Use at most ${BUTTONS_MAX} buttons.`),
  }),
]);

export const builderBlocksSchema = z
  .array(builderBlockSchema)
  .max(MAX_BLOCKS, `Use at most ${MAX_BLOCKS} blocks.`);

export type BuilderButton = z.infer<typeof builderButtonSchema>;
export type BuilderBlock = z.infer<typeof builderBlockSchema>;

export function emptyBlock(kind: BuilderBlock["kind"]): BuilderBlock {
  switch (kind) {
    case "header":
      return { kind, text: "" };
    case "section":
      return { kind, text: "" };
    case "divider":
      return { kind };
    case "context":
      return { kind, text: "" };
    case "image":
      return { kind, imageUrl: "", altText: "", title: "" };
    case "actions":
      return {
        kind,
        buttons: [{ label: "", url: "", style: "primary" }],
      };
  }
}

export function buildSlackBlocks(blocks: BuilderBlock[]): SlackBlock[] {
  return blocks.map((block, index) => {
    switch (block.kind) {
      case "header":
        return {
          type: "header",
          text: { type: "plain_text", text: block.text, emoji: true },
        };
      case "section":
        return {
          type: "section",
          text: { type: "mrkdwn", text: block.text },
        };
      case "divider":
        return { type: "divider" };
      case "context":
        return {
          type: "context",
          elements: [{ type: "mrkdwn", text: block.text }],
        };
      case "image":
        return {
          type: "image",
          image_url: block.imageUrl,
          alt_text: block.altText,
          ...(block.title?.trim()
            ? { title: { type: "plain_text", text: block.title, emoji: true } }
            : {}),
        };
      case "actions":
        return {
          type: "actions",
          elements: block.buttons.map((button, buttonIndex) => ({
            type: "button",
            action_id: `${linkButtonAction}${index}_${buttonIndex}`,
            text: { type: "plain_text", text: button.label, emoji: true },
            url: button.url,
            ...(button.style === "default" ? {} : { style: button.style }),
          })),
        };
    }
  });
}

// campaigns saved before december 2026 hold finished slack blocks instead of builder blocks
export function storedSlackBlocks(stored: unknown): SlackBlock[] {
  if (!Array.isArray(stored)) return [];
  const builderBlocks = readBuilderBlocks(stored);
  if (builderBlocks.length > 0) return buildSlackBlocks(builderBlocks);
  return stored.filter((block) => typeof block?.type === "string") as SlackBlock[];
}

const unsubscribeLink = /https?:\/\/[^\s|<>"/]+\/unsubscribe(?=[\s|<>"?#]|$)/;

// matched by path, because the job that sends campaigns does not know the site address
export function hasUnsubscribeLink(content: string | SlackBlock[]): boolean {
  return unsubscribeLink.test(typeof content === "string" ? content : JSON.stringify(content));
}

export function blocksFallbackText(blocks: BuilderBlock[]): string {
  const lines = blocks.flatMap((block) => {
    switch (block.kind) {
      case "header":
      case "section":
      case "context":
        return [block.text];
      case "image":
        return [block.title?.trim() || block.altText];
      case "actions":
        return block.buttons.map((button) => button.label);
      case "divider":
        return [];
    }
  });
  const text = lines.map((line) => line.trim()).filter(Boolean).join("\n");
  return text.slice(0, SECTION_MAX) || "A message from Embassy";
}

export function validateBuilderBlocks(value: unknown): {
  ok: true;
  value: BuilderBlock[];
} | {
  ok: false;
  error: string;
} {
  const parsed = builderBlocksSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues
        .map((issue) => {
          const path = issue.path.join(".");
          return path ? `${path}: ${issue.message}` : issue.message;
        })
        .join(" "),
    };
  }
  if (parsed.data.length === 0) {
    return { ok: false, error: "Add at least one block." };
  }
  return { ok: true, value: parsed.data };
}

export function readBuilderBlocks(value: unknown): BuilderBlock[] {
  if (!Array.isArray(value)) return [];
  const blocks: BuilderBlock[] = [];
  for (const item of value) {
    const parsed = builderBlockSchema.safeParse(item);
    if (parsed.success) blocks.push(parsed.data);
  }
  return blocks;
}
