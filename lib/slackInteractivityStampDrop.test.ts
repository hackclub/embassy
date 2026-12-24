import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";

let claimOutcome: Record<string, unknown> = { kind: "unavailable", dropId: "drop_1" };
const claimStampDrop = mock(async (input: Record<string, unknown>) => {
	void input;
	return claimOutcome;
});

type FetchCall = { url: string; init?: RequestInit };
let fetchCalls: FetchCall[] = [];

function jsonOk(payload: unknown): Response {
	return new Response(JSON.stringify(payload), {
		status: 200,
		headers: { "content-type": "application/json" },
	});
}

const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
	const url = String(input);
	fetchCalls.push({ url, init });
	if (url.startsWith("https://slack.com/api/")) return jsonOk({ ok: true });
	return new Response("", { status: 200 });
});
const realFetch = globalThis.fetch;

mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("@/lib/services/slackStampDropClaim.service", () => ({ claimStampDrop }));

const { handleBlockAction } = await import("@/lib/slack-interactivity");

const originalToken = process.env.SLACK_BOT_TOKEN;
const originalFeature = process.env.FEATURE_SLACK_OUTREACH;

function restoreEnv(name: string, value: string | undefined) {
	if (value === undefined) delete process.env[name];
	else process.env[name] = value;
}

const base = {
	value: "drop_1",
	responseUrl: "https://hooks.slack.com/actions/1",
	channelId: "D1",
	messageTs: "111.222",
};

function responseBodies() {
	return fetchCalls
		.filter((call) => call.url === base.responseUrl)
		.map((call) => JSON.parse(String(call.init?.body)) as Record<string, unknown>);
}

beforeEach(() => {
	process.env.SLACK_BOT_TOKEN = "token";
	process.env.FEATURE_SLACK_OUTREACH = "";
	claimOutcome = { kind: "unavailable", dropId: "drop_1" };
	claimStampDrop.mockClear();
	fetchMock.mockClear();
	fetchCalls = [];
	globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterAll(() => {
	mock.restore();
	if (globalThis.fetch === (fetchMock as unknown as typeof fetch)) {
		globalThis.fetch = realFetch;
	}
	restoreEnv("SLACK_BOT_TOKEN", originalToken);
	restoreEnv("FEATURE_SLACK_OUTREACH", originalFeature);
});

describe("stamp drop claims", () => {
	it("lets the first clicker claim without the outreach flag", async () => {
		claimOutcome = {
			kind: "claimed",
			dropId: "drop_1",
			amount: 2,
			balance: 9,
			channelId: "D1",
			messageTs: "111.222",
			winnerSlackId: "U1",
		};
		await handleBlockAction({
			...base,
			userId: "U1",
			actionId: "stamp_drop_claim",
		});
		expect(claimStampDrop).toHaveBeenCalledWith({
			dropId: "drop_1",
			slackId: "U1",
			channelId: "D1",
			messageTs: "111.222",
		});
		const bodies = responseBodies();
		expect(bodies).toHaveLength(2);
		expect(bodies[0]?.replace_original).toBe(true);
		expect(bodies[0]?.text).toBe("<@U1> claimed 2 stamps.");
		expect(bodies[1]).toMatchObject({
			response_type: "ephemeral",
			replace_original: false,
			text: "You claimed 2 stamps! Your new balance is 9.",
		});
	});

	it("tells a late clicker who already won the stamp drop", async () => {
		claimOutcome = {
			kind: "alreadyClaimed",
			dropId: "drop_1",
			amount: 2,
			channelId: "D1",
			messageTs: "111.222",
			winnerSlackId: "U2",
		};
		await handleBlockAction({
			...base,
			userId: "U1",
			actionId: "stamp_drop_claim",
		});
		const update = fetchCalls.find((call) => call.url.endsWith("/chat.update"));
		expect(update).toBeDefined();
		const ephemeral = responseBodies().find((body) => body.response_type === "ephemeral");
		expect(ephemeral?.text).toBe("Too late — <@U2> already claimed this drop.");
	});

	it("tells an unlinked user to link their account without spending the drop", async () => {
		claimOutcome = { kind: "unlinked", dropId: "drop_1" };
		await handleBlockAction({ ...base, userId: "U9", actionId: "stamp_drop_claim" });
		expect(responseBodies()).toEqual([
			{
				response_type: "ephemeral",
				replace_original: false,
				text: "Link your Hack Club account to Embassy before claiming stamp drops.",
			},
		]);
	});

	it("refuses a banned user's claim", async () => {
		claimOutcome = { kind: "banned", dropId: "drop_1" };
		await handleBlockAction({ ...base, userId: "U1", actionId: "stamp_drop_claim" });
		expect(responseBodies()[0]?.text).toBe(
			"That Embassy account is banned, so it can't claim stamps.",
		);
	});

	it("says when a stamp drop is no longer available", async () => {
		await handleBlockAction({ ...base, userId: "U1", actionId: "stamp_drop_claim" });
		expect(responseBodies()[0]?.text).toBe("This stamp drop is no longer available.");
	});
});
