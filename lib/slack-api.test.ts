import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { SlackMessage } from "@/lib/slack";
import {
  callSlack,
  callSlackForm,
  classifySlackError,
  inviteToChannel,
  listChannelMembers,
  openDm,
  postDm,
  SlackApiError,
  updateDm,
} from "@/lib/slack-api";

describe("classifySlackError", () => {
  it("treats missing users and bots as permanent", () => {
    for (const code of [
      "user_not_found",
      "users_not_found",
      "user_disabled",
      "user_not_visible",
      "cannot_dm_bot",
      "invalid_users",
      "cannot_dm_self",
    ]) {
      expect(classifySlackError(code)).toBe("permanent");
    }
  });

  it("treats rate limits and server errors as transient", () => {
    expect(classifySlackError("ratelimited")).toBe("transient");
    expect(classifySlackError("rate_limited")).toBe("transient");
    expect(classifySlackError("internal_error")).toBe("transient");
    expect(classifySlackError("anything", 429)).toBe("transient");
    expect(classifySlackError("anything", 503)).toBe("transient");
  });

  it("treats a repeat invite and a deleted message as permanent", () => {
    expect(classifySlackError("already_in_channel", 200)).toBe("permanent");
    expect(classifySlackError("message_not_found", 200)).toBe("permanent");
  });

  it("treats auth and scope codes as config", () => {
    for (const code of [
      "invalid_auth",
      "not_authed",
      "token_revoked",
      "token_expired",
      "not_allowed_token_type",
      "missing_scope",
      "account_inactive",
      "slack_disabled",
    ]) {
      expect(classifySlackError(code)).toBe("config");
    }
  });

  it("treats a code it does not know as unknown, not config", () => {
    expect(classifySlackError("something_new")).toBe("unknown");
    expect(classifySlackError("is_archived")).toBe("unknown");
    expect(new SlackApiError("chat.postMessage", "something_new", 200, null).failureClass).toBe(
      "unknown",
    );
  });

  it("exposes the class from the error", () => {
    const error = new SlackApiError("conversations.open", "user_not_found", 200, null);
    expect(error.failureClass).toBe("permanent");
    expect(error.message).toBe("slack_conversations.open_user_not_found");
  });
});

type FetchCall = { url: string; init: RequestInit };

let originalFetch: typeof fetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(respond: (call: FetchCall) => Response | Promise<Response>): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return calls;
}

function onlyCall(calls: FetchCall[]): FetchCall {
  expect(calls).toHaveLength(1);
  const call = calls[0];
  if (!call) throw new Error("expected one slack request");
  return call;
}

function bodyOf(call: FetchCall): Record<string, unknown> {
  return JSON.parse(String(call.init.body)) as Record<string, unknown>;
}

function jsonResponse(payload: unknown, init: ResponseInit = {}): Response {
  const headers = {
    "content-type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  return new Response(JSON.stringify(payload), { ...init, headers });
}

async function captureError(run: () => Promise<unknown>): Promise<SlackApiError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof SlackApiError) return error;
    throw error;
  }
  throw new Error("expected the slack call to fail");
}

describe("callSlack", () => {
  it("posts to the method url with the token and json body", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true }));

    await callSlack("bot-token", "conversations.open", { users: "slack-user" });

    const call = onlyCall(calls);
    expect(call.url).toBe("https://slack.com/api/conversations.open");
    expect(call.init.method).toBe("POST");
    expect(call.init.cache).toBe("no-store");
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    const headers = call.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer bot-token");
    expect(headers["Content-Type"]).toBe("application/json; charset=utf-8");
    expect(bodyOf(call)).toEqual({ users: "slack-user" });
  });

  it("surfaces the slack error code and message", async () => {
    stubFetch(() => jsonResponse({ ok: false, error: "cannot_dm_bot" }));

    const error = await captureError(() => callSlack("bot-token", "conversations.open", {}));

    expect(error.method).toBe("conversations.open");
    expect(error.code).toBe("cannot_dm_bot");
    expect(error.status).toBe(200);
    expect(error.failureClass).toBe("permanent");
    expect(error.message).toBe("slack_conversations.open_cannot_dm_bot");
  });

  it("clamps retry-after and keeps 429 transient", async () => {
    stubFetch(() =>
      jsonResponse({ ok: false }, { status: 429, headers: { "retry-after": "120" } }),
    );

    const error = await captureError(() => callSlack("bot-token", "chat.postMessage", {}));

    expect(error.code).toBe("http_429");
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(30);
    expect(error.failureClass).toBe("transient");
  });

  it("ignores a retry-after it cannot parse", async () => {
    stubFetch(() =>
      jsonResponse({ ok: false }, { status: 503, headers: { "retry-after": "soon" } }),
    );

    const error = await captureError(() => callSlack("bot-token", "chat.postMessage", {}));

    expect(error.code).toBe("http_503");
    expect(error.retryAfterSeconds).toBeNull();
    expect(error.failureClass).toBe("transient");
  });

  it("reports a rejected fetch as a transient network error", async () => {
    stubFetch(() => Promise.reject(new TypeError("fetch failed")));

    const error = await captureError(() => callSlack("bot-token", "chat.postMessage", {}));

    expect(error.code).toBe("network_error");
    expect(error.status).toBe(0);
    expect(error.retryAfterSeconds).toBeNull();
    expect(error.failureClass).toBe("transient");
    expect(error.message).toBe("slack_chat.postMessage_network_error");
  });

  it("reports a timeout abort as a transient network error", async () => {
    stubFetch(() => Promise.reject(new DOMException("timed out", "TimeoutError")));

    const error = await captureError(() => callSlack("bot-token", "chat.postMessage", {}));

    expect(error.code).toBe("network_error");
    expect(error.failureClass).toBe("transient");
  });

  it("reports an unparseable body as a transient network error", async () => {
    stubFetch(() => new Response("not json", { status: 200 }));

    const error = await captureError(() => callSlack("bot-token", "chat.postMessage", {}));

    expect(error.code).toBe("network_error");
    expect(error.status).toBe(200);
    expect(error.failureClass).toBe("transient");
  });

  it("reports a non-object body as a transient network error", async () => {
    stubFetch(() => jsonResponse(null));

    const error = await captureError(() => callSlack("bot-token", "chat.postMessage", {}));

    expect(error.code).toBe("network_error");
    expect(error.failureClass).toBe("transient");
  });
});

describe("listChannelMembers", () => {
  it("follows the cursor and unions members across pages", async () => {
    const calls = stubFetch((call) => {
      const cursor = new URL(call.url).searchParams.get("cursor");
      return cursor === "page2"
        ? jsonResponse({
            ok: true,
            members: ["U3", "U4"],
            response_metadata: { next_cursor: "" },
          })
        : jsonResponse({
            ok: true,
            members: ["U1", "U2"],
            response_metadata: { next_cursor: "page2" },
          });
    });

    const members = await listChannelMembers("bot-token", "C1");

    expect([...members].sort()).toEqual(["U1", "U2", "U3", "U4"]);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const url = new URL(call.url);
      expect(`${url.origin}${url.pathname}`).toBe("https://slack.com/api/conversations.members");
      expect(url.searchParams.get("channel")).toBe("C1");
      expect(url.searchParams.get("limit")).toBe("200");
      expect(call.init.method).toBe("GET");
      expect(call.init.body).toBeUndefined();
      expect((call.init.headers as Record<string, string>).Authorization).toBe("Bearer bot-token");
    }
    expect(new URL(calls[1]!.url).searchParams.get("cursor")).toBe("page2");
  });

  it("throws a SlackApiError when slack rejects the call", async () => {
    stubFetch(() => jsonResponse({ ok: false, error: "missing_scope" }));

    const error = await captureError(() => listChannelMembers("bot-token", "C1"));

    expect(error.method).toBe("conversations.members");
    expect(error.code).toBe("missing_scope");
    expect(error.status).toBe(200);
  });
});

describe("dm helpers", () => {
  const message: SlackMessage = { text: "hello", blocks: [{ type: "section" }] };

  it("opens a dm and returns the channel id", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true, channel: { id: "dm-channel" } }));

    expect(await openDm("bot-token", "slack-user")).toBe("dm-channel");

    const call = onlyCall(calls);
    expect(call.url).toBe("https://slack.com/api/conversations.open");
    expect(bodyOf(call)).toEqual({ users: "slack-user" });
  });

  it("rejects an open response without a channel id", async () => {
    stubFetch(() => jsonResponse({ ok: true, channel: {} }));

    const error = await captureError(() => openDm("bot-token", "slack-user"));

    expect(error.code).toBe("no_channel");
    expect(error.message).toBe("slack_conversations.open_no_channel");
  });

  it("posts the message with a client message id and no unfurls", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true, ts: "1700000000.000100" }));

    expect(await postDm("bot-token", "dm-channel", message, "client-1")).toBe(
      "1700000000.000100",
    );

    const call = onlyCall(calls);
    expect(call.url).toBe("https://slack.com/api/chat.postMessage");
    expect(bodyOf(call)).toEqual({
      channel: "dm-channel",
      text: "hello",
      blocks: [{ type: "section" }],
      unfurl_links: false,
      unfurl_media: false,
      client_msg_id: "client-1",
    });
  });

  it("rejects a post response without a timestamp", async () => {
    stubFetch(() => jsonResponse({ ok: true }));

    const error = await captureError(() => postDm("bot-token", "dm-channel", message, "client-1"));

    expect(error.code).toBe("no_ts");
    expect(error.message).toBe("slack_chat.postMessage_no_ts");
  });

  it("updates the message in place", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true }));

    await updateDm("bot-token", "dm-channel", "1700000000.000100", message);

    const call = onlyCall(calls);
    expect(call.url).toBe("https://slack.com/api/chat.update");
    expect(bodyOf(call)).toEqual({
      channel: "dm-channel",
      ts: "1700000000.000100",
      text: "hello",
      blocks: [{ type: "section" }],
    });
  });

  it("invites the person to the updates channel", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true }));

    await inviteToChannel("bot-token", "updates-channel", "slack-user");

    const call = onlyCall(calls);
    expect(call.url).toBe("https://slack.com/api/conversations.invite");
    expect(bodyOf(call)).toEqual({ channel: "updates-channel", users: "slack-user" });
  });
});

describe("callSlackForm", () => {
  it("posts form-encoded params with the token", async () => {
    const calls = stubFetch(() => jsonResponse({ ok: true, messages: [] }));

    await callSlackForm("bot-token", "conversations.replies", {
      channel: "C1",
      ts: "1700000000.000100",
      limit: 15,
    });

    const call = onlyCall(calls);
    expect(call.url).toBe("https://slack.com/api/conversations.replies");
    const headers = call.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer bot-token");
    expect(headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const params = new URLSearchParams(String(call.init.body));
    expect(params.get("channel")).toBe("C1");
    expect(params.get("ts")).toBe("1700000000.000100");
    expect(params.get("limit")).toBe("15");
  });

  it("surfaces the slack error code", async () => {
    stubFetch(() => jsonResponse({ ok: false, error: "thread_not_found" }));
    const error = await captureError(() =>
      callSlackForm("bot-token", "conversations.replies", { channel: "C1", ts: "1" }),
    );
    expect(error.code).toBe("thread_not_found");
  });
});
