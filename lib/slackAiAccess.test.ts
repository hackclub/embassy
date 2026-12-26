import { afterAll, afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import type { ChatTurn } from '@/lib/slack-ai';
import type { Completion } from '@/lib/slackBot/types';

const say = (content: string): Completion => ({ content, toolCalls: [] });
const call = (name: string, args: Record<string, unknown> = {}): Completion => ({
	content: '',
	toolCalls: [
		{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }
	]
});

const realPrisma = { ...(await import('@/lib/prisma')) };
const findUser = mock<(query: { where: { slackId: string } }) => Promise<{ role: string } | null>>(
	async () => null
);
const queueRead = mock(async () => [{ status: 'SUBMITTED', _count: { _all: 7 } }]);
const oldestRead = mock(async () => null);
mock.module('@/lib/prisma', () => ({
	...realPrisma,
	prisma: {
		slackAiEvent: { createMany: async () => ({ count: 1 }) },
		user: { findUnique: findUser },
		submission: { groupBy: queueRead, findFirst: oldestRead }
	}
}));
const realAvatar = { ...(await import('@/lib/slack-avatar')) };
mock.module('@/lib/slack-avatar', () => ({
	...realAvatar,
	fetchSlackDisplayName: async () => 'Pixel'
}));
const { handleSlackAiEvent } = await import('@/lib/slack-ai');
const { publicDefinitions } = await import('@/lib/slackBot/tools');

afterAll(() => {
	mock.module('@/lib/prisma', () => realPrisma);
	mock.module('@/lib/slack-avatar', () => realAvatar);
});

const event = {
	eventId: 'EvPublicChat',
	userId: 'UWORKSPACE',
	channel: 'DCHAT',
	text: 'hello',
	ts: '1700000000.000100'
};
const savedToken = process.env.SLACK_BOT_TOKEN;
const savedAllowlist = process.env.SLACK_AI_ALLOWED_SLACK_IDS;
let postedTexts: string[];
let slackReads: string[];
let replyRequests: Array<{ contentType: string | undefined; body: string }>;

beforeEach(() => {
	process.env.SLACK_BOT_TOKEN = 'test-token';
	process.env.SLACK_AI_ALLOWED_SLACK_IDS = 'USOMEONEELSE';
	postedTexts = [];
	slackReads = [];
	replyRequests = [];
	findUser.mockReset().mockResolvedValue(null);
	queueRead.mockClear();
	oldestRead.mockClear();
	spyOn(globalThis, 'fetch').mockImplementation((async (input, init) => {
		const method = String(input).split('/').at(-1) ?? '';
		if (method === 'chat.postMessage') {
			postedTexts.push(JSON.parse(String(init?.body)).text);
			return Response.json({ ok: true });
		}
		if (method === 'conversations.replies') {
			const headers = init?.headers as Record<string, string>;
			replyRequests.push({ contentType: headers['Content-Type'], body: String(init?.body) });
			return Response.json({ ok: true, messages: [] });
		}
		slackReads.push(method);
		return Response.json({ ok: true, channels: [{ id: 'CGENERAL', name: 'general' }] });
	}) as typeof fetch);
});

afterEach(() => {
	mock.restore();
	if (savedToken === undefined) delete process.env.SLACK_BOT_TOKEN;
	else process.env.SLACK_BOT_TOKEN = savedToken;
	if (savedAllowlist === undefined) delete process.env.SLACK_AI_ALLOWED_SLACK_IDS;
	else process.env.SLACK_AI_ALLOWED_SLACK_IDS = savedAllowlist;
});

describe('Slack bot access', () => {
	it('loads the thread with form-encoded params and tells the model who asks', async () => {
		const threaded = { ...event, threadTs: '1700000000.000001' };
		let seen: ChatTurn[] = [];

		await handleSlackAiEvent(threaded, {
			complete: async (messages) => {
				seen = messages;
				return say('Hello!');
			}
		});

		expect(replyRequests).toHaveLength(1);
		expect(replyRequests[0]?.contentType).toBe('application/x-www-form-urlencoded');
		const params = new URLSearchParams(replyRequests[0]?.body);
		expect(params.get('channel')).toBe('DCHAT');
		expect(params.get('ts')).toBe('1700000000.000001');
		const requester = seen.find((turn) => turn.content.startsWith('Requester:'));
		expect(requester?.content).toContain('Pixel');
		expect(requester?.content).toContain('<@UWORKSPACE>');
	});

	it('lets an unregistered workspace member chat when the role lookup fails', async () => {
		findUser.mockRejectedValue(new Error('database unavailable'));

		await handleSlackAiEvent(event, { complete: async () => say('Hello!') });

		expect(postedTexts).toEqual(['Hello!']);
		expect(slackReads).toEqual([]);
	});

	for (const role of [null, 'PARTICIPANT', 'ORGANIZER', 'ADMIN'] as const) {
		for (const tool of ['slack_list_channels', 'embassy_queue_stats']) {
			it(`refuses ${tool} for ${role ?? 'an unregistered member'}`, async () => {
				findUser.mockResolvedValue(role ? { role } : null);
				const replies = [call(tool, { role: 'SUPERADMIN' })];

				await handleSlackAiEvent(event, {
					complete: async (messages, options) => {
						expect(options.tools).toEqual(publicDefinitions);
						if (replies.length) return replies.shift()!;
						expect(messages.at(-1)?.content).toContain('superadmin');
						return say('Only superadmins can use tools.');
					}
				});

				expect(postedTexts).toEqual(['Only superadmins can use tools.']);
				expect(slackReads).toEqual([]);
				expect(queueRead).not.toHaveBeenCalled();
				expect(oldestRead).not.toHaveBeenCalled();
			});
		}
	}

	it('lets a linked superadmin execute a tool and answer from its result', async () => {
		findUser.mockImplementation(async (query) => {
			return query.where.slackId === event.userId ? { role: 'SUPERADMIN' } : null;
		});
		const replies = [call('slack_list_channels')];

		await handleSlackAiEvent(event, {
			complete: async (messages) => {
				if (replies.length) return replies.shift()!;
				expect(messages.at(-1)?.content).toContain('general');
				return say('I can see general.');
			}
		});

		expect(slackReads).toEqual(['conversations.list']);
		expect(postedTexts).toEqual(['I can see general.']);
	});

	it('fails closed when the role lookup fails, including injected tool runners', async () => {
		findUser.mockRejectedValue(new Error('database unavailable'));
		const runTool = mock(async () => ({ secret: 'must not be read' }));
		const replies = [call('embassy_queue_stats')];

		await handleSlackAiEvent(event, {
			complete: async () => replies.shift() ?? say('The lookup failed.'),
			runTool
		});

		expect(runTool).not.toHaveBeenCalled();
		expect(postedTexts).toEqual(['The lookup failed.']);
	});

	it("rechecks the sender's role for every tool call", async () => {
		// the first read only decides which tools to offer
		findUser
			.mockResolvedValueOnce({ role: 'SUPERADMIN' })
			.mockResolvedValueOnce({ role: 'SUPERADMIN' })
			.mockResolvedValue({ role: 'ADMIN' });
		const results: string[] = [];
		const replies = [
			call('slack_list_channels'),
			call('slack_list_channels'),
			say('Tool access was revoked.')
		];

		await handleSlackAiEvent(event, {
			complete: async (messages: ChatTurn[]) => {
				results.push(messages.at(-1)?.content ?? '');
				return replies.shift()!;
			}
		});

		expect(results[1]).toContain('general');
		expect(results[2]).toContain('superadmin');
		expect(slackReads).toEqual(['conversations.list']);
		expect(postedTexts).toEqual(['Tool access was revoked.']);
	});

	it('answers a streak freeze grant request itself and refuses a non-superadmin', async () => {
		findUser.mockResolvedValue({ role: 'ADMIN' });
		const complete = mock(async () => say('should not be asked'));

		await handleSlackAiEvent(
			{ ...event, text: 'give <@UMUFEED> 1 streak freeze', mentions: ['UMUFEED'] },
			{ complete }
		);

		expect(complete).not.toHaveBeenCalled();
		expect(postedTexts).toEqual(['Granting streak freezes is for Embassy superadmins only.']);
	});
});

describe('stamp grant routing', () => {
	it('answers a stamp grant request itself and refuses a non-superadmin', async () => {
		findUser.mockResolvedValue({ role: 'ADMIN' });
		const complete = mock(async () => say('should not be asked'));

		await handleSlackAiEvent(
			{ ...event, text: 'give <@UMUFEED> 1 stamp', mentions: ['UMUFEED'] },
			{ complete }
		);

		expect(complete).not.toHaveBeenCalled();
		expect(postedTexts).toEqual(['Granting stamps is for Embassy superadmins only.']);
	});
});
