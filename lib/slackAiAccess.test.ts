import { afterAll, afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import type { ChatTurn } from '@/lib/slack-ai';

const realPrisma = { ...(await import('@/lib/prisma')) };
const findUser = mock<
	(query: { where: { slackId: string } }) => Promise<{ id?: string; role: string } | null>
>(async () => null);
const queueRead = mock(async () => [{ status: 'SUBMITTED', _count: { _all: 7 } }]);
const oldestRead = mock(async () => null);
const freezeCreate = mock<(query: { data: Record<string, unknown> }) => Promise<object>>(
	async () => ({})
);
mock.module('@/lib/prisma', () => ({
	...realPrisma,
	prisma: {
		slackAiEvent: { createMany: async () => ({ count: 1 }) },
		user: { findUnique: findUser },
		submission: { groupBy: queueRead, findFirst: oldestRead },
		streakFreeze: { create: freezeCreate }
	}
}));
const { handleSlackAiEvent } = await import('@/lib/slack-ai');

afterAll(() => {
	mock.module('@/lib/prisma', () => realPrisma);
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

beforeEach(() => {
	process.env.SLACK_BOT_TOKEN = 'test-token';
	process.env.SLACK_AI_ALLOWED_SLACK_IDS = 'USOMEONEELSE';
	postedTexts = [];
	slackReads = [];
	findUser.mockReset().mockResolvedValue(null);
	queueRead.mockClear();
	oldestRead.mockClear();
	freezeCreate.mockReset().mockResolvedValue({});
	spyOn(globalThis, 'fetch').mockImplementation((async (input, init) => {
		const method = String(input).split('/').at(-1) ?? '';
		if (method === 'chat.postMessage') {
			postedTexts.push(JSON.parse(String(init?.body)).text);
			return Response.json({ ok: true });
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
	it('lets an unregistered workspace member chat without a role lookup', async () => {
		findUser.mockRejectedValue(new Error('database unavailable'));

		await handleSlackAiEvent(event, { complete: async () => '{"answer":"Hello!"}' });

		expect(postedTexts).toEqual(['Hello!']);
		expect(slackReads).toEqual([]);
	});

	for (const role of [null, 'PARTICIPANT', 'ORGANIZER', 'ADMIN'] as const) {
		for (const tool of ['slack_list_channels', 'embassy_queue_stats']) {
			it(`refuses ${tool} for ${role ?? 'an unregistered member'}`, async () => {
				findUser.mockResolvedValue(role ? { role } : null);
				const replies = [`{"tool":"${tool}","args":{"role":"SUPERADMIN"}}`];

				await handleSlackAiEvent(event, {
					complete: async (messages) => {
						if (replies.length) return replies.shift()!;
						expect(messages.at(-1)?.content).toContain('superadmin');
						return '{"answer":"Only superadmins can use tools."}';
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
		const replies = ['{"tool":"slack_list_channels","args":{}}'];

		await handleSlackAiEvent(event, {
			complete: async (messages) => {
				if (replies.length) return replies.shift()!;
				expect(messages.at(-1)?.content).toContain('general');
				return '{"answer":"I can see general."}';
			}
		});

		expect(slackReads).toEqual(['conversations.list']);
		expect(postedTexts).toEqual(['I can see general.']);
	});

	it('fails closed when the role lookup fails, including injected tool runners', async () => {
		findUser.mockRejectedValue(new Error('database unavailable'));
		const runTool = mock(async () => ({ secret: 'must not be read' }));
		const replies = ['{"tool":"embassy_queue_stats","args":{}}'];

		await handleSlackAiEvent(event, {
			complete: async () => replies.shift() ?? '{"answer":"The lookup failed."}',
			runTool
		});

		expect(runTool).not.toHaveBeenCalled();
		expect(postedTexts).toEqual(['The lookup failed.']);
	});

	it("rechecks the sender's role for every tool call", async () => {
		findUser.mockResolvedValueOnce({ role: 'SUPERADMIN' }).mockResolvedValue({ role: 'ADMIN' });
		const results: string[] = [];
		const replies = [
			'{"tool":"slack_list_channels","args":{}}',
			'{"tool":"slack_list_channels","args":{}}',
			'{"answer":"Tool access was revoked."}'
		];

		await handleSlackAiEvent(event, {
			complete: async (messages: ChatTurn[]) => {
				results.push(messages.at(-1)?.content ?? '');
				return replies.shift() ?? '';
			}
		});

		expect(results[1]).toContain('general');
		expect(results[2]).toContain('superadmin');
		expect(slackReads).toEqual(['conversations.list']);
		expect(postedTexts).toEqual(['Tool access was revoked.']);
	});
});

describe('Slack streak freeze grants', () => {
	const freezeEvent = {
		...event,
		eventId: 'EvFreeze',
		text: 'give them streak freeze',
		mentionedSlackIds: ['UTARGET']
	};
	const requester = { id: 'requesterId', role: 'SUPERADMIN' };
	const target = { id: 'targetId', role: 'PARTICIPANT' };
	const accountOf = async (query: { where: { slackId: string } }) =>
		({ UWORKSPACE: requester, UTARGET: target })[query.where.slackId] ?? null;
	const noModel = async (): Promise<string> => {
		throw new Error('a freeze request must not reach the model');
	};

	it('gives the mentioned person, not the requester, one free freeze for today', async () => {
		findUser.mockImplementation(accountOf);

		await handleSlackAiEvent(freezeEvent, { complete: noModel });

		expect(freezeCreate).toHaveBeenCalledTimes(1);
		expect(freezeCreate.mock.calls[0]?.[0].data).toEqual({
			userId: 'targetId',
			day: new Date().toISOString().slice(0, 10),
			type: 'granted',
			stampsCost: 0
		});
		expect(postedTexts).toHaveLength(1);
		expect(postedTexts[0]).toStartWith('Gave <@UTARGET> a streak freeze');
	});

	for (const role of [null, 'PARTICIPANT', 'ADMIN'] as const) {
		it(`refuses a grant from ${role ?? 'an unregistered member'}`, async () => {
			findUser.mockImplementation(async (query) =>
				query.where.slackId === 'UWORKSPACE' ? (role ? { id: 'requesterId', role } : null) : target
			);

			await handleSlackAiEvent(freezeEvent, { complete: noModel });

			expect(freezeCreate).not.toHaveBeenCalled();
			expect(postedTexts).toEqual(['Only Embassy superadmins can give streak freezes.']);
		});
	}

	it('writes nothing when the mentioned person has no Embassy account', async () => {
		findUser.mockImplementation(async (query) =>
			query.where.slackId === 'UWORKSPACE' ? requester : null
		);

		await handleSlackAiEvent(freezeEvent, { complete: noModel });

		expect(freezeCreate).not.toHaveBeenCalled();
		expect(postedTexts[0]).toContain('<@UTARGET> has no Embassy account yet');
	});

	it('refuses to guess between several mentioned people', async () => {
		findUser.mockImplementation(accountOf);

		await handleSlackAiEvent(
			{ ...freezeEvent, mentionedSlackIds: ['UTARGET', 'UOTHER'] },
			{ complete: noModel }
		);

		expect(freezeCreate).not.toHaveBeenCalled();
		expect(postedTexts).toEqual(['Mention exactly one person to give a streak freeze to.']);
	});

	it('reports an existing freeze for today instead of failing', async () => {
		findUser.mockImplementation(accountOf);
		freezeCreate.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));

		await handleSlackAiEvent(freezeEvent, { complete: noModel });

		expect(postedTexts).toEqual(['<@UTARGET> already has a streak freeze for today.']);
	});

	it('leaves questions about freezes without a mention to the assistant', async () => {
		await handleSlackAiEvent(
			{ ...event, text: 'how do I give someone a streak freeze?' },
			{ complete: async () => '{"answer":"Ask a superadmin."}' }
		);

		expect(findUser).not.toHaveBeenCalled();
		expect(postedTexts).toEqual(['Ask a superadmin.']);
	});
});
