import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { createHmac } from "node:crypto";

const outreach = {
	id: "or_1",
	userId: "user_1",
	channelId: "D1",
	messageTs: "111.222",
	user: { slackId: "U1", slackDmConsent: "ALLOWED" },
};

const findUniqueOutreach = mock(async () => outreach);
const findUniqueUser = mock(async () => ({ slackDmConsent: "ALLOWED" }));
const updateUser = mock(async () => ({}));
const auditCreate = mock(async (input: { data: Record<string, unknown> }) => input);
const findUniqueShoutout = mock(async () => null);

type FetchCall = { url: string; init?: RequestInit };
let fetchCalls: FetchCall[] = [];
let inviteError: string | null = null;

function jsonOk(payload: unknown): Response {
	return new Response(JSON.stringify(payload), {
		status: 200,
		headers: { "content-type": "application/json" },
	});
}

const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
	const url = String(input);
	fetchCalls.push({ url, init });
	if (url.endsWith("/conversations.invite") && inviteError) {
		return jsonOk({ ok: false, error: inviteError });
	}
	if (url.startsWith("https://slack.com/api/")) return jsonOk({ ok: true });
	return new Response("", { status: 200 });
});
const realFetch = globalThis.fetch;

const updateManyDelivery = mock(async (_args: unknown) => ({ count: 1 }));

mock.module("@/lib/prisma", () => ({
	prisma: {
		slackOutreach: { findUnique: findUniqueOutreach },
		user: { findUnique: findUniqueUser, update: updateUser },
		auditLog: { create: auditCreate },
		slackShoutout: { findUnique: findUniqueShoutout },
		slackCampaignDelivery: { updateMany: updateManyDelivery },
	},
}));

const { handleBlockAction, parseBlockActions, verifySlackSignature } = await import(
	"@/lib/slack-interactivity"
);

const originalToken = process.env.SLACK_BOT_TOKEN;
const originalFeature = process.env.FEATURE_SLACK_OUTREACH;
const originalChannel = process.env.SLACK_UPDATES_CHANNEL_ID;

function restoreEnv(name: string, value: string | undefined) {
	if (value === undefined) {
		delete process.env[name];
	} else {
		process.env[name] = value;
	}
}

function sign(secret: string, timestamp: string, body: string): string {
	return "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
}

describe("verifySlackSignature", () => {
	const secret = "shhh";
	const timestamp = "1700000000";
	const body = "payload=%7B%7D";

	it("accepts a correct signature", () => {
		expect(
			verifySlackSignature({
				secret,
				timestamp,
				signature: sign(secret, timestamp, body),
				body,
				now: 1700000000_000,
			}),
		).toBe(true);
	});

	it("rejects a wrong secret", () => {
		expect(
			verifySlackSignature({
				secret: "other",
				timestamp,
				signature: sign(secret, timestamp, body),
				body,
				now: 1700000000_000,
			}),
		).toBe(false);
	});

	it("rejects a tampered body", () => {
		expect(
			verifySlackSignature({
				secret,
				timestamp,
				signature: sign(secret, timestamp, body),
				body: body + "x",
				now: 1700000000_000,
			}),
		).toBe(false);
	});

	it("rejects a stale timestamp", () => {
		expect(
			verifySlackSignature({
				secret,
				timestamp,
				signature: sign(secret, timestamp, body),
				body,
				now: 1700000000_000 + 6 * 60 * 1000,
			}),
		).toBe(false);
	});

	it("rejects a timestamp too far in the future", () => {
		expect(
			verifySlackSignature({
				secret,
				timestamp,
				signature: sign(secret, timestamp, body),
				body,
				now: 1700000000_000 - 6 * 60 * 1000,
			}),
		).toBe(false);
	});

	it("rejects a non-integer timestamp", () => {
		expect(
			verifySlackSignature({
				secret,
				timestamp: "1700000000.5",
				signature: sign(secret, "1700000000.5", body),
				body,
				now: 1700000000_000,
			}),
		).toBe(false);
	});

	it("rejects a missing signature", () => {
		expect(
			verifySlackSignature({ secret, timestamp, signature: "", body, now: 1700000000_000 }),
		).toBe(false);
	});

	it("rejects a malformed signature", () => {
		expect(
			verifySlackSignature({
				secret,
				timestamp,
				signature: "v0=not-base64!!",
				body,
				now: 1700000000_000,
			}),
		).toBe(false);
	});
});

describe("parseBlockActions", () => {
	it("parses the first action and its context", () => {
		const payload = {
			type: "block_actions",
			user: { id: "U1" },
			actions: [
				{ action_id: "outreach_deny", value: "or_1" },
				{ action_id: "outreach_allow", value: "or_2" },
			],
			response_url: "https://hooks.slack.com/actions/1",
			container: { channel_id: "D1" },
			message: { ts: "111.222" },
		};
		const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
		expect(parseBlockActions(body)).toEqual({
			userId: "U1",
			actionId: "outreach_deny",
			value: "or_1",
			responseUrl: "https://hooks.slack.com/actions/1",
			channelId: "D1",
			messageTs: "111.222",
		});
	});

	it("passes the action time through for replay checks", () => {
		const payload = {
			type: "block_actions",
			user: { id: "U1" },
			actions: [{ action_id: "shoutout_cheer", value: "so_1", action_ts: "1700000000.000100" }],
			response_url: "https://hooks.slack.com/actions/1",
		};
		const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
		expect(parseBlockActions(body)?.actionTs).toBe("1700000000.000100");
	});

	it("returns null for another payload type", () => {
		const body = new URLSearchParams({
			payload: JSON.stringify({ type: "view_submission", user: { id: "U1" } }),
		}).toString();
		expect(parseBlockActions(body)).toBeNull();
	});

	it("returns null for malformed JSON", () => {
		expect(parseBlockActions("payload=nope")).toBeNull();
	});

	it("returns null when the payload is missing", () => {
		expect(parseBlockActions("")).toBeNull();
	});
});

describe("campaign link presses", () => {
	it("records the press only for the person who got the message", async () => {
		process.env.FEATURE_SLACK_OUTREACH = "true";
		await handleBlockAction({
			userId: "U1",
			actionId: "compose_link_2_0",
			value: "delivery1",
			responseUrl: "https://hooks.slack.com/x",
		});
		restoreEnv("FEATURE_SLACK_OUTREACH", originalFeature);
		expect(updateManyDelivery).toHaveBeenCalledTimes(1);
		expect(updateManyDelivery.mock.calls[0]?.[0]).toMatchObject({
			where: { id: "delivery1", pressedAt: null, user: { slackId: "U1" } },
		});
	});
});

describe("handleBlockAction", () => {
	beforeEach(() => {
		process.env.SLACK_BOT_TOKEN = "token";
		process.env.FEATURE_SLACK_OUTREACH = "true";
		process.env.SLACK_UPDATES_CHANNEL_ID = "C1";
		findUniqueOutreach.mockClear();
		updateUser.mockClear();
		auditCreate.mockClear();
		fetchMock.mockClear();
		fetchCalls = [];
		inviteError = null;
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		findUniqueOutreach.mockImplementation(async () => outreach);
		findUniqueUser.mockImplementation(async () => ({ slackDmConsent: "ALLOWED" }));
	});

	const base = {
		value: "or_1",
		responseUrl: "https://hooks.slack.com/actions/1",
		channelId: "D1",
		messageTs: "111.222",
	};

	function inviteCalls(): FetchCall[] {
		return fetchCalls.filter((call) => call.url.endsWith("/conversations.invite"));
	}

	it("ignores a click from a different Slack user", async () => {
		await handleBlockAction({ ...base, userId: "U2", actionId: "outreach_deny" });
		expect(updateUser).not.toHaveBeenCalled();
		expect(fetchCalls).toHaveLength(0);
	});

	it("handles a cheer without the outreach flag or a recipient match", async () => {
		process.env.FEATURE_SLACK_OUTREACH = "";
		await handleBlockAction({
			...base,
			userId: "U9",
			actionId: "shoutout_cheer",
			actionTs: "1700000000.000100",
		});
		expect(findUniqueShoutout).toHaveBeenCalled();
		expect(findUniqueOutreach).not.toHaveBeenCalled();
	});

	it("ignores a click on a link button", async () => {
		await handleBlockAction({ ...base, value: "", userId: "U1", actionId: "shoutout_demo" });
		expect(findUniqueOutreach).not.toHaveBeenCalled();
		expect(fetchCalls).toHaveLength(0);
	});

	it("denies consent", async () => {
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_deny" });
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: expect.objectContaining({ slackDmConsent: "DENIED", slackDmConsentSource: "dm" }),
		});
		const audit = auditCreate.mock.calls[0]?.[0];
		expect(auditCreate).toHaveBeenCalledTimes(1);
		expect(audit?.data).toMatchObject({
			action: "SLACK_DM_CONSENT_CHANGED",
			actor: "user_1",
			actorType: "RECIPIENT",
			afterValue: { consent: "DENIED", source: "dm" },
		});
		expect(fetchCalls.some((call) => call.url === base.responseUrl)).toBe(true);
	});

	it("turns consent back on", async () => {
		findUniqueUser.mockImplementation(async () => ({ slackDmConsent: "DENIED" }));
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_allow" });
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: expect.objectContaining({ slackDmConsent: "ALLOWED", slackDmConsentSource: "dm" }),
		});
		const audit = auditCreate.mock.calls[0]?.[0];
		expect(auditCreate).toHaveBeenCalledTimes(1);
		expect(audit?.data).toMatchObject({
			action: "SLACK_DM_CONSENT_CHANGED",
			actorType: "RECIPIENT",
			afterValue: { consent: "ALLOWED", source: "dm" },
		});
		expect(fetchCalls.some((call) => call.url === base.responseUrl)).toBe(true);
	});

	it("clears the unreachable flag when consent is turned back on", async () => {
		findUniqueUser.mockImplementation(async () => ({ slackDmConsent: "DENIED" }));
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_allow" });
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: expect.objectContaining({
				slackDmConsent: "ALLOWED",
				slackUnreachableAt: null,
				slackUnreachableReason: null,
			}),
		});
	});

	it("does not rewrite or audit consent that is already set", async () => {
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_allow" });
		expect(updateUser).not.toHaveBeenCalled();
		expect(auditCreate).not.toHaveBeenCalled();
	});

	it("invites and records the join", async () => {
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_join_channel" });
		const [invite] = inviteCalls();
		expect(invite?.url).toBe("https://slack.com/api/conversations.invite");
		expect((invite?.init?.headers as Record<string, string>).Authorization).toBe("Bearer token");
		expect(JSON.parse(String(invite?.init?.body))).toEqual({ channel: "C1", users: "U1" });
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: {
				slackChannelJoinedAt: expect.any(Date),
				slackUnreachableAt: null,
				slackUnreachableReason: null,
			},
		});
	});

	it("treats a repeat invite as a successful join", async () => {
		inviteError = "already_in_channel";
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_join_channel" });
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: {
				slackChannelJoinedAt: expect.any(Date),
				slackUnreachableAt: null,
				slackUnreachableReason: null,
			},
		});
	});

	it("marks the person unreachable when the invite fails permanently", async () => {
		inviteError = "user_not_found";
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_join_channel" });
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: { slackUnreachableAt: expect.any(Date), slackUnreachableReason: "user_not_found" },
		});
		expect(fetchCalls.some((call) => call.url === base.responseUrl)).toBe(true);
	});

	it("records consent without a bot token", async () => {
		process.env.SLACK_BOT_TOKEN = "";
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_deny" });
		expect(findUniqueOutreach).toHaveBeenCalled();
		expect(updateUser).toHaveBeenCalledWith({
			where: { id: "user_1" },
			data: expect.objectContaining({ slackDmConsent: "DENIED", slackDmConsentSource: "dm" }),
		});
		expect(auditCreate).toHaveBeenCalledTimes(1);
		expect(fetchCalls.some((call) => call.url === base.responseUrl)).toBe(true);
	});

	it("does not invite without a bot token", async () => {
		process.env.SLACK_BOT_TOKEN = "";
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_join_channel" });
		expect(inviteCalls()).toHaveLength(0);
		expect(updateUser).not.toHaveBeenCalled();
		expect(fetchCalls).toHaveLength(0);
	});

	it("sends a join-failed message when the channel is not configured", async () => {
		process.env.SLACK_UPDATES_CHANNEL_ID = "";
		await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_join_channel" });
		expect(inviteCalls()).toHaveLength(0);
		expect(updateUser).not.toHaveBeenCalled();
		const post = fetchCalls.find((call) => call.url === base.responseUrl);
		const body = JSON.parse(String(post?.init?.body)) as { text: string };
		expect(body.text).toContain("isn't set up yet");
		expect(body.text).not.toContain("<");
		expect(body.text).not.toContain("|");
	});
});

afterAll(() => {
	mock.restore();
	if (globalThis.fetch === (fetchMock as unknown as typeof fetch)) {
		globalThis.fetch = realFetch;
	}
	restoreEnv("SLACK_BOT_TOKEN", originalToken);
	restoreEnv("FEATURE_SLACK_OUTREACH", originalFeature);
	restoreEnv("SLACK_UPDATES_CHANNEL_ID", originalChannel);
});
