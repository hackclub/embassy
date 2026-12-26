import { createLogger } from '@/lib/logger';
import { callSlackForm } from '@/lib/slack-api';
import { maxHistoryTurns } from './answer';
import type { ChatTurn } from './types';

const threadLog = createLogger({ component: 'slack-ai' });
const maxTurnChars = 4000;

export interface ThreadEvent {
	userId: string;
	channel: string;
	ts: string;
	threadTs?: string;
	isDm?: boolean;
	botUserId?: string;
}

export async function loadThread(token: string, event: ThreadEvent): Promise<ChatTurn[]> {
	if (!event.threadTs) return [];

	try {
		// slack returns the oldest first, so fetch wide and keep the tail
		const payload = await callSlackForm(token, 'conversations.replies', {
			channel: event.channel,
			ts: event.threadTs,
			limit: 200
		});
		const rows = Array.isArray(payload.messages) ? payload.messages : [];
		const turns: ChatTurn[] = [];
		for (const row of rows) {
			if (!row || typeof row !== 'object') continue;
			const message = row as Record<string, unknown>;
			if (message.ts === event.ts) continue;
			const content = typeof message.text === 'string' ? message.text.slice(0, maxTurnChars) : '';
			if (!content) continue;
			if (message.bot_id) {
				// another bot must not be able to speak as this one
				const ours = event.botUserId ? message.user === event.botUserId : event.isDm;
				if (ours) turns.push({ role: 'assistant', content });
				continue;
			}
			// nor other people in the thread as the sender
			if (message.user === event.userId) turns.push({ role: 'user', content });
		}
		return turns.slice(-maxHistoryTurns);
	} catch (error) {
		threadLog.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			'could not load the Slack thread'
		);
		return [];
	}
}
