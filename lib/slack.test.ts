import { afterEach, describe, expect, it } from "bun:test";
import {
  buildReviewDm,
  escapeMrkdwn,
  isSlackEnabled,
  reviewStatusLabel,
  sendReviewDm,
} from "./slack";

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.FEATURE_SLACK;
  delete process.env.SLACK_BOT_TOKEN;
});

describe("review notification wording", () => {
  it("uses the same outcome words as the project card", () => {
    expect(reviewStatusLabel("ACCEPTED")).toBe("Approved");
    expect(reviewStatusLabel("REJECTED", "changes")).toBe("Changes requested");
    expect(reviewStatusLabel("REJECTED", "rejected")).toBe("Rejected");
    expect(reviewStatusLabel("REJECTED", null)).toBe("Rejected");
  });

  it("escapes mrkdwn so a reviewer note cannot inject a mention or link", () => {
    expect(escapeMrkdwn("<@U123> & <!channel>")).toBe(
      "&lt;@U123&gt; &amp; &lt;!channel&gt;",
    );
  });

  it("names the project, the status and the reviewer note", () => {
    const message = buildReviewDm({
      title: "My Widget",
      status: "REJECTED",
      ariDecision: "changes",
      note: "Add a README and resubmit.",
      dashboardUrl: "https://embassy.example/me",
    });
    const text = JSON.stringify(message.blocks);
    expect(message.text).toBe('Your project "My Widget" has been reviewed: Changes requested.');
    expect(text).toContain("*My Widget*");
    expect(text).toContain("Changes requested");
    expect(text).toContain("Add a README and resubmit.");
    expect(text).toContain("https://embassy.example/me");
  });

  it("escapes the reviewer note inside the blocks", () => {
    const message = buildReviewDm({
      title: "X",
      status: "REJECTED",
      note: "Ping <@U123> please",
    });
    expect(JSON.stringify(message.blocks)).toContain("&lt;@U123&gt;");
    expect(JSON.stringify(message.blocks)).not.toContain("<@U123>");
  });

  it("falls back to a note line when the reviewer left none", () => {
    const message = buildReviewDm({ title: "X", status: "ACCEPTED", note: "  " });
    expect(JSON.stringify(message.blocks)).toContain("didn't leave one");
  });
});

describe("Slack enablement", () => {
  it("is off unless both the flag and the token are set", () => {
    expect(isSlackEnabled()).toBe(false);
    process.env.FEATURE_SLACK = "true";
    expect(isSlackEnabled()).toBe(false);
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    expect(isSlackEnabled()).toBe(true);
    delete process.env.FEATURE_SLACK;
    expect(isSlackEnabled()).toBe(false);
  });
});

describe("sendReviewDm", () => {
  it("does nothing when Slack is not configured", async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    const result = await sendReviewDm({
      slackId: "U_Maker",
      title: "Widget",
      status: "ACCEPTED",
    });
    expect(result.ok).toBe(false);
    expect(called).toBe(false);
  });

  it("opens the DM then posts the message to it", async () => {
    process.env.FEATURE_SLACK = "true";
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) });
      if (String(input).endsWith("conversations.open")) {
        return new Response(JSON.stringify({ ok: true, channel: { id: "D123" } }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const result = await sendReviewDm({
      slackId: "U_Maker",
      title: "Widget",
      status: "ACCEPTED",
      note: "Nice work.",
    });

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    const [openCall, postCall] = calls;
    expect(openCall?.url).toBe("https://slack.com/api/conversations.open");
    expect(openCall?.body).toEqual({ users: "U_Maker" });
    expect(postCall?.url).toBe("https://slack.com/api/chat.postMessage");
    expect(postCall?.body.channel).toBe("D123");
    expect(String(postCall?.body.text)).toContain("Widget");
    expect(Array.isArray(postCall?.body.blocks)).toBe(true);
  });

  it("surfaces a Slack API error instead of throwing", async () => {
    process.env.FEATURE_SLACK = "true";
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    globalThis.fetch = (async (input: string) => {
      if (String(input).endsWith("conversations.open")) {
        return new Response(JSON.stringify({ ok: false, error: "cannot_dm_bot" }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const result = await sendReviewDm({
      slackId: "U_Bot",
      title: "Widget",
      status: "REJECTED",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("cannot_dm_bot");
  });
});
