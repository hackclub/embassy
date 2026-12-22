import { beforeEach, describe, expect, test } from 'bun:test';
import type { SlackMessage } from '@/lib/slack';
import { handleCheer, type CheerDeps } from './cheer';

let cheers: Map<string, { active: boolean; actionTs: string }>;
let updates: SlackMessage[];
let status: string;
let afterUpdate: () => void;

const deps: CheerDeps = {
	findShoutout: async () => ({
		status,
		channelId: 'C1',
		messageTs: '1.1',
		message: { text: 'hi', blocks: [] }
	}),
	toggle: async (_shoutoutId, slackId, actionTs) => {
		const stored = cheers.get(slackId);
		if (stored && Number(stored.actionTs) >= Number(actionTs)) return false;
		cheers.set(slackId, { active: stored ? !stored.active : true, actionTs });
		return true;
	},
	countCheers: async () => [...cheers.values()].filter((cheer) => cheer.active).length,
	updateMessage: async (_channelId, _messageTs, message) => {
		updates.push(message);
		afterUpdate();
	}
};

function click(userId: string, actionTs: string, messageTs = '1.1') {
	return handleCheer({ userId, value: 'so1', channelId: 'C1', messageTs, actionTs }, deps);
}

function lastLabel() {
	return JSON.stringify(updates.at(-1)).match(/Congratulate[^"]*/)?.[0];
}

beforeEach(() => {
	cheers = new Map();
	updates = [];
	status = 'SENT';
	afterUpdate = () => {};
});

describe('handleCheer', () => {
	test('counts one per person and a second click takes it back', async () => {
		await click('U1', '10.0');
		await click('U2', '11.0');
		expect(lastLabel()).toBe('Congratulate · 2');
		await click('U1', '12.0');
		expect(lastLabel()).toBe('Congratulate · 1');
		await click('U2', '13.0');
		expect(lastLabel()).toBe('Congratulate');
	});

	test('a replayed click changes nothing', async () => {
		await click('U1', '10.0');
		await click('U1', '10.0');
		expect(updates).toHaveLength(1);
		expect(lastLabel()).toBe('Congratulate · 1');
	});

	test('updates again when the count moved during the update', async () => {
		afterUpdate = () => cheers.set('U2', { active: true, actionTs: '10.5' });
		await click('U1', '10.0');
		expect(updates).toHaveLength(2);
		expect(lastLabel()).toBe('Congratulate · 2');
	});

	test('ignores a click that does not match a sent post', async () => {
		await click('U1', '10.0', '9.9');
		status = 'QUEUED';
		await click('U1', '11.0');
		expect(cheers.size).toBe(0);
		expect(updates).toHaveLength(0);
	});
});
