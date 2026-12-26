import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { createHmac } from 'node:crypto';

const secret = 'test-secret';
const claimed = new Set<string>();
const leaves = new Set<string>();
const posts: string[] = [];
let pending: Promise<unknown>[] = [];

const nextServer = await import('next/server');

mock.module('next/server', () => ({
	...nextServer,
	after: (run: () => Promise<unknown>) => {
		pending.push(run());
	}
}));
mock.module('@/lib/prisma', () => ({
	prisma: {
		slackAiEvent: {
			createMany: async ({ data }: { data: { id: string }[] }) => {
				const fresh = data.filter((row) => !claimed.has(row.id));
				for (const row of fresh) claimed.add(row.id);
				return { count: fresh.length };
			}
		},
		slackChannelLeave: {
			createMany: async ({
				data,
				skipDuplicates
			}: {
				data: { slackId: string; channelId: string }[];
				skipDuplicates?: boolean;
			}) => {
				const keys = data.map((row) => `${row.slackId} ${row.channelId}`);
				if (!skipDuplicates && keys.some((key) => leaves.has(key))) throw new Error('unique');
				for (const key of keys) leaves.add(key);
				return { count: keys.length };
			}
		}
	}
}));
mock.module('@/lib/slackStampGrant', () => ({
	parseStampGrant: () => ({}),
	stampGrantDeps: {},
	stampGrantReply: async () => 'granted'
}));

globalThis.fetch = (async (url: string | URL) => {
	posts.push(String(url));
	return Response.json({ ok: true, ts: '2' });
}) as typeof fetch;

const { POST } = await import('./route');

function request(
	payload: unknown,
	{ age = 0, signedWith = secret }: { age?: number; signedWith?: string } = {}
) {
	const body = JSON.stringify(payload);
	const timestamp = String(Math.floor(Date.now() / 1000) - age);
	const signature = createHmac('sha256', signedWith).update(`v0:${timestamp}:${body}`);
	return new Request('http://localhost/api/webhooks/slack/events', {
		method: 'POST',
		body,
		headers: {
			'x-slack-request-timestamp': timestamp,
			'x-slack-signature': `v0=${signature.digest('hex')}`
		}
	});
}

const message = {
	type: 'event_callback',
	event_id: 'Ev1',
	event: { type: 'message', channel_type: 'im', user: 'U1', channel: 'D1', text: 'hi', ts: '1' }
};
const left = {
	type: 'event_callback',
	event: { type: 'member_left_channel', user: 'U1', channel: 'C1' }
};

beforeEach(() => {
	process.env.SLACK_SIGNING_SECRET = secret;
	process.env.SLACK_BOT_TOKEN = 'test-token';
	process.env.FEATURE_SLACK_AI = 'true';
	process.env.HACKCLUB_AI_API_KEY = 'test-key';
	claimed.clear();
	leaves.clear();
	posts.length = 0;
	pending = [];
});

describe('slack events', () => {
	test('a wrong signature or an old timestamp is refused and records nothing', async () => {
		for (const options of [{ signedWith: 'other' }, { age: 10 * 60 }]) {
			expect((await POST(request(left, options))).status).toBe(401);
			expect((await POST(request(message, options))).status).toBe(401);
		}
		await Promise.all(pending);
		expect(leaves.size).toBe(0);
		expect(posts).toEqual([]);
	});

	test('without a signing secret nothing is accepted', async () => {
		process.env.SLACK_SIGNING_SECRET = '';
		expect((await POST(request(left, { signedWith: '' }))).status).toBe(503);
		expect(leaves.size).toBe(0);
	});

	test('a repeated message delivery is answered once', async () => {
		expect((await POST(request(message))).status).toBe(200);
		await Promise.all(pending);
		const answered = posts.length;
		expect(answered).toBeGreaterThan(0);
		expect((await POST(request(message))).status).toBe(200);
		await Promise.all(pending);
		expect(posts).toHaveLength(answered);
	});

	test('a repeated channel leave is acknowledged and stored once', async () => {
		expect((await POST(request(left))).status).toBe(200);
		expect((await POST(request(left))).status).toBe(200);
		expect(leaves.size).toBe(1);
	});
});
