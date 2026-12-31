import { beforeEach, describe, expect, test } from 'bun:test';
import type { SlackMessage } from '@/lib/slack';
import { SlackApiError } from '@/lib/slack-api';
import {
	runShoutouts,
	type ShipContext,
	type ShoutoutPerson,
	type ShoutoutRow,
	type ShoutoutStore
} from './dispatch';

const now = new Date('2026-10-23T12:00:00.000Z');
const hourMs = 60 * 60 * 1000;

type State = ShoutoutRow & {
	status: string;
	nextAttemptAt: Date;
	errorCode?: string;
	message?: SlackMessage;
	sentAt?: Date;
};

let rows: State[];
let ship: ShipContext;
let posts: SlackMessage[];
let failures: unknown[];
let lastText: string | null;
let clock: Date;

function person(userId: string, overrides: Partial<ShoutoutPerson> = {}): ShoutoutPerson {
	return {
		userId,
		slackId: userId.toUpperCase(),
		celebrateInSlack: true,
		bannedAt: null,
		...overrides
	};
}

function row(id: string, overrides: Partial<State> = {}): State {
	return {
		id,
		kind: 'SHIP',
		userId: 'u1',
		projectId: 'p1',
		submissionId: 'sub1',
		shipNumber: 1,
		streak: null,
		personalBest: false,
		attempts: 0,
		createdAt: new Date(now.getTime() - hourMs),
		status: 'QUEUED',
		nextAttemptAt: now,
		...overrides
	};
}

function find(id: string): State {
	return rows.find((candidate) => candidate.id === id)!;
}

const store: ShoutoutStore = {
	failStuck: async () => {},
	loadDue: async (at, _limit, kind) =>
		rows
			.filter(
				(item) => item.kind === kind && item.status === 'QUEUED' && item.nextAttemptAt <= at
			)
			.sort(
				(first, second) =>
					(first.createdAt.getTime() - second.createdAt.getTime()) *
					(kind === 'SHIP' ? -1 : 1)
			),
	lastShipSentAt: async () =>
		rows
			.filter((item) => item.kind === 'SHIP' && item.status === 'SENT' && item.sentAt)
			.map((item) => item.sentAt!)
			.sort((first, second) => second.getTime() - first.getTime())[0] ?? null,
	expireShips: async (createdBefore) => {
		for (const item of rows) {
			if (
				item.kind === 'SHIP' &&
				item.status === 'QUEUED' &&
				item.createdAt < createdBefore
			) {
				item.status = 'SKIPPED';
			}
		}
	},
	loadShip: async () => ship,
	loadPerson: async (userId) => ship.people.find((item) => item.userId === userId) ?? null,
	lastStreakText: async () => lastText,
	claim: async (id) => {
		if (find(id).status !== 'QUEUED') return false;
		find(id).status = 'SENDING';
		return true;
	},
	skip: async (id) => {
		find(id).status = 'SKIPPED';
	},
	postpone: async (id, nextAttemptAt) => {
		find(id).nextAttemptAt = nextAttemptAt;
	},
	markSent: async (id, sent) => {
		Object.assign(find(id), { status: 'SENT', message: sent.message, sentAt: sent.sentAt });
	},
	markFailed: async (id, errorCode) => {
		Object.assign(find(id), { status: 'FAILED', errorCode });
	},
	requeue: async (id, retry) => {
		Object.assign(find(id), { status: 'QUEUED', ...retry });
	}
};

function run(channelId: string | undefined = 'C1') {
	return runShoutouts({
		token: 'token',
		channelId,
		store,
		post: async (_token, _channelId, message) => {
			const failure = failures.shift();
			if (failure) throw failure;
			posts.push(message);
			return `ts${posts.length}`;
		},
		now: () => clock,
		random: () => 0
	});
}

beforeEach(() => {
	rows = [row('so1')];
	clock = now;
	posts = [];
	failures = [];
	lastText = null;
	ship = {
		status: 'SUBMITTED',
		projectId: 'p1',
		project: {
			title: 'Robot arm',
			description: 'It waves.',
			demoUrl: null,
			githubUrl: 'https://github.com/maker/arm',
			thumbnailUrl: 'https://example.com/arm.png',
			deletedAt: null,
			permanentlyRejectedAt: null,
			flaggedAt: null
		},
		people: [person('u1')]
	};
});

describe('runShoutouts', () => {
	test('posts once, without a cheer button, and never again', async () => {
		await run();
		await run();
		expect(posts).toHaveLength(1);
		expect(JSON.stringify(posts[0])).not.toContain('shoutout_cheer');
		expect(find('so1').status).toBe('SENT');
	});

	test('does nothing without a channel', async () => {
		const result = await run('');
		expect(result.off).toBe(true);
		expect(find('so1').status).toBe('QUEUED');
	});

	test('names the whole team in one post without a first ship line', async () => {
		ship.people = [person('u1'), person('u2')];
		await run();
		expect(posts).toHaveLength(1);
		expect(posts[0]?.text).toContain('<@U1> and <@U2>');
		expect(posts[0]?.text).not.toContain('first');
	});

	test('leaves out people who opted out, are banned or have no slack id', async () => {
		ship.people = [
			person('u1', { celebrateInSlack: false }),
			person('u2'),
			person('u3', { bannedAt: now }),
			person('u4', { slackId: null })
		];
		await run();
		expect(posts[0]?.text).toContain('<@U2>');
		expect(posts[0]?.text).not.toMatch(/<@U[134]>/);
	});

	test.each([
		['the maker opted out', () => (ship.people = [person('u1', { celebrateInSlack: false })])],
		['the maker is banned', () => (ship.people = [person('u1', { bannedAt: now })])],
		['the project was deleted', () => (ship.project!.deletedAt = now)],
		['the project was rejected for good', () => (ship.project!.permanentlyRejectedAt = now)],
		['the ship was rejected', () => (ship.status = 'REJECTED')],
		['the row is old', () => (rows[0]!.createdAt = new Date(now.getTime() - 73 * hourMs))]
	])('skips silently when %s', async (_name, change) => {
		change();
		await run();
		expect(posts).toHaveLength(0);
		expect(find('so1').status).toBe('SKIPPED');
	});

	test('holds a flagged project for later', async () => {
		ship.project!.flaggedAt = now;
		await run();
		expect(find('so1').status).toBe('QUEUED');
		expect(find('so1').nextAttemptAt.getTime()).toBeGreaterThan(now.getTime());
		expect(posts).toHaveLength(0);
	});

	test('waits while the ship is still being looked at', async () => {
		ship.status = 'FRAUD_REVIEW';
		await run();
		expect(find('so1').status).toBe('QUEUED');
		expect(posts).toHaveLength(0);
	});

	test('posts streaks and expires old ones', async () => {
		rows = [
			row('so1', { kind: 'STREAK', streak: 5 }),
			row('so2', {
				kind: 'STREAK',
				streak: 7,
				createdAt: new Date(now.getTime() - 49 * hourMs)
			})
		];
		await run();
		await run();
		expect(posts).toHaveLength(1);
		expect(find('so2').status).toBe('SKIPPED');
	});

	test('posts one per run', async () => {
		rows = [
			row('so1', { kind: 'STREAK', streak: 3 }),
			row('so2', { kind: 'STREAK', streak: 4, userId: 'u2' })
		];
		ship.people = [person('u1'), person('u2')];
		await run();
		expect(posts).toHaveLength(1);
		await run();
		expect(posts).toHaveLength(2);
	});

	test('leaves ten hours between ship posts', async () => {
		rows = [row('so1'), row('so2')];
		await run();
		clock = new Date(now.getTime() + 10 * hourMs - 1);
		await run();
		expect(posts).toHaveLength(1);
		clock = new Date(now.getTime() + 10 * hourMs);
		await run();
		expect(posts).toHaveLength(2);
	});

	test('posts a streak while ships wait', async () => {
		rows = [row('so1'), row('so2'), row('so3', { kind: 'STREAK', streak: 3 })];
		await run();
		await run();
		expect(posts).toHaveLength(2);
		expect(find('so2').status).toBe('QUEUED');
		expect(find('so3').status).toBe('SENT');
	});

	test('posts the newest waiting ship', async () => {
		rows = [row('so1', { createdAt: new Date(now.getTime() - 5 * hourMs) }), row('so2')];
		await run();
		expect(find('so2').status).toBe('SENT');
		expect(find('so1').status).toBe('QUEUED');
	});

	test('drops a ship that waited past three days without posting it', async () => {
		rows = [row('so1'), row('so2')];
		await run();
		clock = new Date(now.getTime() + 73 * hourMs);
		await run();
		expect(posts).toHaveLength(1);
		expect(find('so2').status).toBe('SKIPPED');
	});

	test('does not repeat the last streak line for someone else', async () => {
		rows = [row('so1', { kind: 'STREAK', streak: 3 })];
		await run();
		lastText = posts[0]!.text.replace('U1', 'U2');
		rows = [row('so2', { kind: 'STREAK', streak: 3 })];
		await run();
		expect(posts[1]!.text).not.toBe(posts[0]!.text);
	});

	test('retries after slack refuses, then gives up', async () => {
		failures = [new SlackApiError('chat.postMessage', 'ratelimited', 429, 10)];
		await run();
		expect(find('so1')).toMatchObject({ status: 'QUEUED', attempts: 1 });
		expect(find('so1').nextAttemptAt.getTime()).toBeGreaterThan(now.getTime());

		find('so1').nextAttemptAt = now;
		find('so1').attempts = 4;
		failures = [new SlackApiError('chat.postMessage', 'ratelimited', 429, 10)];
		await run();
		expect(find('so1').status).toBe('FAILED');
	});

	test.each([
		new SlackApiError('chat.postMessage', 'network_error', 0, null),
		new SlackApiError('chat.postMessage', 'http_502', 502, null),
		new SlackApiError('chat.postMessage', 'fatal_error', 200, null)
	])('never retries when the message may have posted: %s', async (failure) => {
		rows = [row('so1'), row('so2')];
		failures = [failure];
		await run();
		expect(find('so1').status).toBe('FAILED');
		expect(posts).toHaveLength(0);
		await run();
		expect(posts).toHaveLength(1);
		expect(find('so1').status).toBe('FAILED');
		expect(find('so2').status).toBe('SENT');
	});

	test('tries once without the picture when slack rejects the blocks', async () => {
		failures = [new SlackApiError('chat.postMessage', 'invalid_blocks', 200, null)];
		await run();
		expect(posts).toHaveLength(1);
		expect(JSON.stringify(posts[0])).not.toContain('accessory');
		expect(find('so1').status).toBe('SENT');
	});
});
