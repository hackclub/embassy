import { describe, expect, it } from "bun:test";
import {
  parseBroadcastMentions,
  parseBroadcastMentionsDeep,
} from "@/lib/slack";

describe("parseBroadcastMentions", () => {
  it("turns @here and @everyone into Slack special mentions", () => {
    expect(parseBroadcastMentions("ping @here and @everyone")).toBe(
      "ping <!here> and <!everyone>",
    );
  });

  it("handles @channel and preserves word boundaries", () => {
    expect(parseBroadcastMentions("@channel: build is green, email a@here.com")).toBe(
      "<!channel>: build is green, email a@here.com",
    );
  });

  it("does not rewrite an existing special mention", () => {
    expect(parseBroadcastMentions("<!here> already set")).toBe("<!here> already set");
  });

  it("strips labels from special mentions so they still notify", () => {
    expect(
      parseBroadcastMentions("<!channel|channel> <!here|here> <!everyone|everyone>"),
    ).toBe("<!channel> <!here> <!everyone>");
  });
});

describe("parseBroadcastMentionsDeep", () => {
  it("walks block kit text, labels and urls", () => {
    const blocks = [
      {
        type: "section",
        text: { type: "mrkdwn", text: "@here journal check" },
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Tell @channel" },
            url: "https://example.com/@everyone",
          },
        ],
      },
    ];

    expect(parseBroadcastMentionsDeep(blocks)).toEqual([
      {
        type: "section",
        text: { type: "mrkdwn", text: "<!here> journal check" },
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Tell <!channel>" },
            url: "https://example.com/@everyone",
          },
        ],
      },
    ]);
  });
});
