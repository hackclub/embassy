import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { createHmac } from "node:crypto";

const handleBlockAction = mock(async () => undefined);
mock.module("@/lib/slack-interactivity", () => ({
  verifySlackSignature: (input: {
    secret: string;
    timestamp: string;
    signature: string;
    body: string;
  }) => {
    const expected =
      "v0=" +
      createHmac("sha256", input.secret)
        .update(`v0:${input.timestamp}:${input.body}`)
        .digest("hex");
    return expected === input.signature;
  },
  parseBlockActions: () => ({
    userId: "U1",
    actionId: "outreach_deny",
    value: "or_1",
    responseUrl: "https://hooks.slack.com/actions/1",
  }),
  handleBlockAction,
}));

mock.module("next/server", () => ({
  after: (work: () => unknown) => {
    void work();
  },
}));

const { POST } = await import("@/app/api/webhooks/slack/interactivity/route");

const secret = "shhh";
const originalFeature = process.env.FEATURE_SLACK_OUTREACH;
const originalToken = process.env.SLACK_BOT_TOKEN;
const originalSecret = process.env.SLACK_SIGNING_SECRET;

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function sign(body: string, timestamp: string): string {
  return "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
}

function request(
  body: string,
  timestamp: string,
  signature: string,
  contentType = "application/x-www-form-urlencoded",
): Request {
  return new Request("http://localhost/api/webhooks/slack/interactivity", {
    method: "POST",
    headers: {
      "content-type": contentType,
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": signature,
    },
    body,
  });
}

describe("slack interactivity route", () => {
  beforeEach(() => {
    process.env.FEATURE_SLACK_OUTREACH = "true";
    process.env.SLACK_BOT_TOKEN = "token";
    process.env.SLACK_SIGNING_SECRET = secret;
    handleBlockAction.mockClear();
  });

  afterEach(() => {
    restoreEnv("FEATURE_SLACK_OUTREACH", originalFeature);
    restoreEnv("SLACK_BOT_TOKEN", originalToken);
    restoreEnv("SLACK_SIGNING_SECRET", originalSecret);
  });

  it("still verifies the signature when the outreach flag is off", async () => {
    process.env.FEATURE_SLACK_OUTREACH = "false";
    const response = await POST(request("payload=%7B%7D", "1", "v0=00"));
    expect(response.status).toBe(401);
    expect(handleBlockAction).not.toHaveBeenCalled();
  });

  it("accepts a case-insensitive feature flag", async () => {
    process.env.FEATURE_SLACK_OUTREACH = "True";
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(request(body, timestamp, sign(body, timestamp)));
    expect(response.status).toBe(200);
    expect(handleBlockAction).toHaveBeenCalledTimes(1);
  });

  it("rejects a bad signature", async () => {
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(request(body, timestamp, "v0=deadbeef"));
    expect(response.status).toBe(401);
    expect(handleBlockAction).not.toHaveBeenCalled();
  });

  it("requires Slack's X-Slack-Request-Timestamp header", async () => {
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(
      new Request("http://localhost/api/webhooks/slack/interactivity", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-slack-timestamp": timestamp,
          "x-slack-signature": sign(body, timestamp),
        },
        body,
      }),
    );
    expect(response.status).toBe(401);
    expect(handleBlockAction).not.toHaveBeenCalled();
  });

  it("returns 503 when the signing secret is missing", async () => {
    process.env.SLACK_SIGNING_SECRET = "  ";
    const response = await POST(request("payload=%7B%7D", "1", "v0=00"));
    expect(response.status).toBe(503);
    expect(handleBlockAction).not.toHaveBeenCalled();
  });

  it("returns 503 for a body over the limit", async () => {
    const body = "x".repeat(101 * 1024);
    const response = await POST(request(body, "1", "v0=00"));
    expect(response.status).toBe(503);
    expect(handleBlockAction).not.toHaveBeenCalled();
  });

  it("answers 200 for a valid signature and handles the action", async () => {
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(request(body, timestamp, sign(body, timestamp)));
    expect(response.status).toBe(200);
    expect(handleBlockAction).toHaveBeenCalledTimes(1);
  });

  it("handles a deny action without a bot token", async () => {
    delete process.env.SLACK_BOT_TOKEN;
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(request(body, timestamp, sign(body, timestamp)));
    expect(response.status).toBe(200);
    expect(handleBlockAction).toHaveBeenCalledTimes(1);
  });

  it("echoes a url_verification challenge without handling an action", async () => {
    const body = JSON.stringify({ type: "url_verification", challenge: "challenge-value" });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(
      request(body, timestamp, sign(body, timestamp), "application/json"),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("challenge-value");
    expect(handleBlockAction).not.toHaveBeenCalled();
  });
});
