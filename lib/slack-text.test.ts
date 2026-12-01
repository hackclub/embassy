import { describe, expect, test } from "bun:test";
import { parseTextSegments, textToSlackBlocks } from "./slack-text";

describe("parseTextSegments", () => {
  test("groups bullet lines and keeps paragraphs", () => {
    expect(parseTextSegments("hello\n\n- one\n* two\n\nbye")).toEqual([
      { kind: "paragraph", text: "hello" },
      { kind: "list", items: ["one", "two"] },
      { kind: "paragraph", text: "bye" },
    ]);
  });

  test("joins indented continuation lines to the previous item", () => {
    expect(parseTextSegments("- one\n  and more")).toEqual([
      { kind: "list", items: ["one\nand more"] },
    ]);
  });

  test("returns nothing for empty text", () => {
    expect(parseTextSegments("  \n\n")).toEqual([]);
  });
});

describe("textToSlackBlocks", () => {
  test("leaves plain text to the caller", () => {
    expect(textToSlackBlocks("hello\nworld")).toEqual([]);
  });

  test("builds a rich_text bullet list next to a section", () => {
    expect(textToSlackBlocks("Intro\n- one\n* two")).toEqual([
      { type: "section", text: { type: "mrkdwn", text: "Intro" } },
      {
        type: "rich_text",
        elements: [
          {
            type: "rich_text_list",
            style: "bullet",
            indent: 0,
            elements: [
              { type: "rich_text_section", elements: [{ type: "text", text: "one" }] },
              { type: "rich_text_section", elements: [{ type: "text", text: "two" }] },
            ],
          },
        ],
      },
    ]);
  });

  test("keeps inline styles and links inside list items", () => {
    const [block] = textToSlackBlocks(
      "- *bold* and <https://example.com|site>",
    );
    expect(block).toEqual({
      type: "rich_text",
      elements: [
        {
          type: "rich_text_list",
          style: "bullet",
          indent: 0,
          elements: [
            {
              type: "rich_text_section",
              elements: [
                { type: "text", text: "bold", style: { bold: true } },
                { type: "text", text: " and " },
                {
                  type: "link",
                  url: "https://example.com",
                  text: "site",
                },
              ],
            },
          ],
        },
      ],
    });
  });

  test("turns @here inside an item into a broadcast element", () => {
    const [block] = textToSlackBlocks("- ping @here");
    expect(JSON.stringify(block)).toContain('"type":"broadcast","range":"here"');
  });

  test("turns a labelled channel mention inside an item into a broadcast element", () => {
    const [block] = textToSlackBlocks("- ping <!channel|channel>");
    expect(JSON.stringify(block)).toContain('"type":"broadcast","range":"channel"');
  });
});
