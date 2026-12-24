import { describe, expect, it, mock } from 'bun:test';
import type { SlackMessage } from '@/lib/slack';
import { SlackApiError } from '@/lib/slack-api';
import { buildStampDropMessage, stampDropClaimAction } from '@/lib/slackStampDrop';
import type { StampDropConfig, StampDropRow, StampDropStore } from './slackStampDrop.service';

mock.module('@/lib/prisma', () => ({ prisma: {} }));

const { randomDelayMs, runStampDrops, stampDropConfig } = await import('./slackStampDrop.service');

type StoredDrop = StampDropRow & { errorCode?: string | null };

function makeStore() {
	const schedules = new Map<string, Date>();
	const storeDrops = new Map<string, StoredDrop>();
	let nextId = 1;

	const store: StampDropStore = {
		failStuck: async () => {},
		ensureSchedule: async (channelId, now) => {
			if (!schedules.has(channelId)) schedules.set(channelId, now);
		},
		claimScheduledDrop: async (input) => {
			const nextDropAt = schedules.get(input.channelId);
			if (!nextDropAt || nextDropAt > input.now) return null;
			schedules.set(input.channelId, input.nextDropAt);
			const drop: StoredDrop = {
				id: `drop_${nextId++}`,
				channelId: input.channelId,
				amount: input.amount,
				status: 'QUEUED',
				scheduledAt: input.now,
				attempts: 0,
				messageTs: null,
				errorCode: null,
			};
			storeDrops.set(drop.id, drop);
			return { ...drop };
		},
		loadDue: async (channelId, now, limit) =>
			[...storeDrops.values()]
				.filter(
					(drop) =>
						drop.channelId === channelId &&
						drop.status === 'QUEUED' &&
						drop.scheduledAt <= now,
				)
				.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())
				.slice(0, limit)
				.map((drop) => ({ ...drop })),
		claimRow: async (id, now) => {
			const drop = storeDrops.get(id);
			if (!drop || drop.status !== 'QUEUED') return false;
			drop.status = 'SENDING';
			drop.attempts += 1;
			drop.scheduledAt = now;
			return true;
		},
		markSent: async (id, sent) => {
			const drop = storeDrops.get(id);
			if (!drop) return;
			drop.status = 'SENT';
			drop.messageTs = sent.messageTs;
			drop.errorCode = null;
		},
		markFailed: async (id, errorCode) => {
			const drop = storeDrops.get(id);
			if (!drop) return;
			drop.status = 'FAILED';
			drop.errorCode = errorCode;
		},
		requeue: async (id, retry) => {
			const drop = storeDrops.get(id);
			if (!drop) return;
			drop.status = 'QUEUED';
			drop.attempts = retry.attempts;
			drop.scheduledAt = retry.scheduledAt;
			drop.errorCode = retry.errorCode;
		},
	};

	return { store, schedules, drops: storeDrops };
}

const config: StampDropConfig = {
	token: 'token',
	channelId: 'C1',
	amount: 2,
	minIntervalMs: 45 * 60 * 1000,
	maxIntervalMs: 180 * 60 * 1000,
};
const now = new Date('2026-12-24T12:00:00.000Z');

function postMock(result: () => string = () => '111.222') {
	return mock(async () => result());
}

describe('stampDropConfig', () => {
	it('stays off without a token or channel', () => {
		expect(stampDropConfig({})).toBeNull();
		expect(stampDropConfig({ SLACK_BOT_TOKEN: 'token' })).toBeNull();
		expect(stampDropConfig({ SLACK_STAMP_DROP_CHANNEL_ID: 'C1' })).toBeNull();
	});

	it('uses safe defaults and parses overrides', () => {
		expect(stampDropConfig({ SLACK_BOT_TOKEN: ' token ', SLACK_STAMP_DROP_CHANNEL_ID: ' C1 ' })).toEqual({
			token: 'token',
			channelId: 'C1',
			amount: 2,
			minIntervalMs: 45 * 60 * 1000,
			maxIntervalMs: 180 * 60 * 1000,
		});
		expect(
			stampDropConfig({
				SLACK_BOT_TOKEN: 'token',
				SLACK_STAMP_DROP_CHANNEL_ID: 'C1',
				SLACK_STAMP_DROP_AMOUNT: '5',
				SLACK_STAMP_DROP_MIN_INTERVAL_MINUTES: '120',
				SLACK_STAMP_DROP_MAX_INTERVAL_MINUTES: '30',
			}),
		).toMatchObject({ amount: 5, minIntervalMs: 30 * 60 * 1000, maxIntervalMs: 120 * 60 * 1000 });
	});
});

describe('randomDelayMs', () => {
	it('stays within the requested range', () => {
		expect(randomDelayMs(100, 200, () => 0)).toBe(100);
		expect(randomDelayMs(100, 200, () => 0.5)).toBe(150);
		expect(randomDelayMs(100, 200, () => 0.999999)).toBe(200);
		expect(randomDelayMs(100, 100, () => 0.5)).toBe(100);
	});
});

describe('runStampDrops', () => {
	it('does nothing when the feature is off', async () => {
		const { store } = makeStore();
		const post = postMock();
		expect(await runStampDrops({ config: null, store, post, now: () => now })).toEqual({
			off: true,
		});
		expect(post).not.toHaveBeenCalled();
	});

	it('posts one drop and schedules the next one in the random window', async () => {
		const { store, schedules, drops } = makeStore();
		const post = postMock();
		const result = await runStampDrops({
			config,
			store,
			post,
			now: () => now,
			random: () => 0.5,
		});

		expect(result).toEqual({ off: false, posted: 1, requeued: 0, failed: 0 });
		expect(post).toHaveBeenCalledTimes(1);
		const [token, channelId, message, clientMsgId] = post.mock.calls[0] as unknown as [
			string,
			string,
			SlackMessage,
			string,
		];
		expect(token).toBe('token');
		expect(channelId).toBe('C1');
		expect(clientMsgId).toBe('drop_1');
		expect(message.blocks[1]).toMatchObject({
			type: 'actions',
			elements: [
				{
					action_id: stampDropClaimAction,
					value: 'drop_1',
					text: { text: 'Claim 2 stamps' },
				},
			],
		});
		expect(drops.get('drop_1')).toMatchObject({ status: 'SENT', messageTs: '111.222' });
		const nextDropAt = schedules.get('C1')?.getTime() ?? 0;
		expect(nextDropAt).toBeGreaterThanOrEqual(now.getTime() + config.minIntervalMs);
		expect(nextDropAt).toBeLessThanOrEqual(now.getTime() + config.maxIntervalMs);
	});

	it('waits for the scheduled time before posting another drop', async () => {
		const { store } = makeStore();
		const post = postMock();
		await runStampDrops({ config, store, post, now: () => now, random: () => 0 });
		post.mockClear();

		const tenMinutesLater = new Date(now.getTime() + 10 * 60 * 1000);
		const result = await runStampDrops({
			config,
			store,
			post,
			now: () => tenMinutesLater,
			random: () => 0,
		});
		expect(result).toEqual({ off: false, posted: 0, requeued: 0, failed: 0 });
		expect(post).not.toHaveBeenCalled();
	});

	it('requeues a transient failure and retries the same drop', async () => {
		const { store, drops } = makeStore();
		const post = postMock(() => {
			throw new SlackApiError('chat.postMessage', 'ratelimited', 200, 2);
		});
		const first = await runStampDrops({
			config,
			store,
			post,
			now: () => now,
			random: () => 0,
		});
		expect(first).toEqual({ off: false, posted: 0, requeued: 1, failed: 0 });
		expect(drops.get('drop_1')).toMatchObject({
			status: 'QUEUED',
			attempts: 1,
			errorCode: 'ratelimited',
			scheduledAt: new Date(now.getTime() + 60 * 1000),
		});

		const retryTime = new Date(now.getTime() + 60 * 1000);
		post.mockImplementation(async () => '111.222');
		const second = await runStampDrops({
			config,
			store,
			post,
			now: () => retryTime,
			random: () => 0,
		});
		expect(second).toEqual({ off: false, posted: 1, requeued: 0, failed: 0 });
		expect(drops.get('drop_1')).toMatchObject({ status: 'SENT', messageTs: '111.222' });
	});

	it('fails a permanent error and reports the Slack error code', async () => {
		const { store, drops } = makeStore();
		const post = postMock(() => {
			throw new SlackApiError('chat.postMessage', 'channel_not_found', 200, null);
		});
		const result = await runStampDrops({
			config,
			store,
			post,
			now: () => now,
			random: () => 0,
		});
		expect(result).toEqual({
			off: false,
			posted: 0,
			requeued: 0,
			failed: 1,
			error: 'channel_not_found',
		});
		expect(drops.get('drop_1')).toMatchObject({ status: 'FAILED', errorCode: 'channel_not_found' });
	});

	it('keeps a config failure queued without spending an attempt', async () => {
		const { store, drops } = makeStore();
		const post = postMock(() => {
			throw new SlackApiError('chat.postMessage', 'invalid_auth', 200, null);
		});
		const result = await runStampDrops({
			config,
			store,
			post,
			now: () => now,
			random: () => 0,
		});
		expect(result).toEqual({
			off: false,
			posted: 0,
			requeued: 1,
			failed: 0,
			error: 'invalid_auth',
		});
		expect(drops.get('drop_1')).toMatchObject({
			status: 'QUEUED',
			attempts: 0,
			errorCode: 'invalid_auth',
		});
	});
});

describe('buildStampDropMessage', () => {
	it('uses singular grammar for a one-stamp drop', () => {
		const message = buildStampDropMessage({ id: 'drop_1', amount: 1 });
		expect(message.text).toBe('Stamp drop! First to claim gets 1 stamp.');
	});
});
