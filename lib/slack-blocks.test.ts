import { describe, expect, it } from "bun:test";
import {
  buildSlackBlocks,
  blocksFallbackText,
  emptyBlock,
  validateBuilderBlocks,
  type BuilderBlock,
} from "@/lib/slack-blocks";

describe("buildSlackBlocks", () => {
  it("maps every block kind to Slack Block Kit", () => {
    const blocks: BuilderBlock[] = [
      { kind: "header", text: "Heads up" },
      { kind: "section", text: "*bold* text" },
      { kind: "divider" },
      { kind: "context", text: "Sent by Embassy" },
      {
        kind: "image",
        imageUrl: "https://example.com/a.png",
        altText: "A screenshot",
        title: "Preview",
      },
      {
        kind: "actions",
        buttons: [
          { label: "Open", url: "https://example.com", style: "primary" },
          { label: "Help", url: "https://example.com/help", style: "default" },
        ],
      },
    ];

    const result = buildSlackBlocks(blocks);

    expect(result[0]).toEqual({
      type: "header",
      text: { type: "plain_text", text: "Heads up", emoji: true },
    });
    expect(result[1]).toEqual({
      type: "section",
      text: { type: "mrkdwn", text: "*bold* text" },
    });
    expect(result[2]).toEqual({ type: "divider" });
    expect(result[3]).toEqual({
      type: "context",
      elements: [{ type: "mrkdwn", text: "Sent by Embassy" }],
    });
    expect(result[4]).toEqual({
      type: "image",
      image_url: "https://example.com/a.png",
      alt_text: "A screenshot",
      title: { type: "plain_text", text: "Preview", emoji: true },
    });

    const actions = result[5] as unknown as {
      elements: Array<Record<string, unknown>>;
    };
    expect(actions.elements[0]).toEqual({
      type: "button",
      action_id: "compose_link_5_0",
      text: { type: "plain_text", text: "Open", emoji: true },
      url: "https://example.com",
      style: "primary",
    });
    expect(actions.elements[1]).not.toHaveProperty("style");
  });
});

describe("blocksFallbackText", () => {
  it("joins the readable parts of each block", () => {
    expect(
      blocksFallbackText([
        { kind: "header", text: "Ship it" },
        { kind: "section", text: "Your project passed review." },
        { kind: "divider" },
        { kind: "actions", buttons: [{ label: "Open", url: "https://example.com", style: "default" }] },
      ]),
    ).toBe("Ship it\nYour project passed review.\nOpen");
  });

  it("never returns an empty string", () => {
    expect(blocksFallbackText([{ kind: "divider" }])).toBe("A message from Embassy");
  });
});

describe("validateBuilderBlocks", () => {
  it("accepts a valid message", () => {
    const parsed = validateBuilderBlocks([
      { kind: "section", text: "  hello  " },
      {
        kind: "actions",
        buttons: [{ label: "Open", url: "https://example.com", style: "primary" }],
      },
    ]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value[0]).toEqual({ kind: "section", text: "hello" });
    }
  });

  it("rejects an empty block list", () => {
    expect(validateBuilderBlocks([])).toEqual({ ok: false, error: "Add at least one block." });
  });

  it("rejects http links", () => {
    const parsed = validateBuilderBlocks([
      {
        kind: "actions",
        buttons: [{ label: "Open", url: "http://example.com", style: "default" }],
      },
    ]);
    expect(parsed.ok).toBe(false);
  });

  it("names the offending path", () => {
    const parsed = validateBuilderBlocks([
      { kind: "section", text: "hi" },
      { kind: "header", text: "" },
    ]);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("1.text");
  });
});

describe("emptyBlock", () => {
  it("starts actions with one button", () => {
    const block = emptyBlock("actions");
    expect(block).toEqual({
      kind: "actions",
      buttons: [{ label: "", url: "", style: "primary" }],
    });
  });
});
