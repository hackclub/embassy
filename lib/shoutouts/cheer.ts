import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import type { SlackMessage } from '@/lib/slack';
import { updateDm } from '@/lib/slack-api';
import { withCheerButton } from './cheerButton';

const cheerLog = createLogger({ component: 'slack-shoutout-cheer' });
const actionTsPattern = /^\d+(\.\d+)?$/;

export type CheerClick = {
	userId: string;
	value: string;
	channelId?: string;
	messageTs?: string;
	actionTs?: string;
};

export type CheerDeps = {
	findShoutout: (id: string) => Promise<{
		status: string;
		channelId: string | null;
		messageTs: string | null;
		message: unknown;
	} | null>;
	// false when this click, or a later one, was already applied
	toggle: (shoutoutId: string, slackId: string, actionTs: string) => Promise<boolean>;
	countCheers: (shoutoutId: string) => Promise<number>;
	updateMessage: (channelId: string, messageTs: string, message: SlackMessage) => Promise<void>;
};

const defaultDeps: CheerDeps = {
	findShoutout: (id) =>
		prisma.slackShoutout.findUnique({
			where: { id },
			select: { status: true, channelId: true, messageTs: true, message: true }
		}),
	toggle: async (shoutoutId, slackId, actionTs) => {
		const changed = await prisma.$executeRaw`
			INSERT INTO "SlackShoutoutCheer" ("shoutoutId", "slackId", "active", "actionTs")
			VALUES (${shoutoutId}, ${slackId}, true, ${actionTs})
			ON CONFLICT ("shoutoutId", "slackId") DO UPDATE
			SET "active" = NOT "SlackShoutoutCheer"."active", "actionTs" = excluded."actionTs"
			WHERE "SlackShoutoutCheer"."actionTs"::numeric < excluded."actionTs"::numeric
		`;
		return changed > 0;
	},
	countCheers: (shoutoutId) =>
		prisma.slackShoutoutCheer.count({ where: { shoutoutId, active: true } }),
	updateMessage: async (channelId, messageTs, message) => {
		const token = process.env.SLACK_BOT_TOKEN?.trim();
		if (token) await updateDm(token, channelId, messageTs, message);
	}
};

// anyone in the workspace may cheer, so there is no account lookup here
export async function handleCheer(click: CheerClick, deps: CheerDeps = defaultDeps): Promise<void> {
	const { value: shoutoutId, userId, actionTs } = click;
	if (!actionTs || !actionTsPattern.test(actionTs)) return;

	const shoutout = await deps.findShoutout(shoutoutId);
	if (!shoutout || shoutout.status !== 'SENT') return;
	const { channelId, messageTs } = shoutout;
	if (!channelId || !messageTs || !shoutout.message) return;
	if (click.channelId !== channelId || click.messageTs !== messageTs) return;

	if (!(await deps.toggle(shoutoutId, userId, actionTs))) return;

	const message = shoutout.message as SlackMessage;
	const update = (count: number) =>
		deps.updateMessage(channelId, messageTs, withCheerButton(message, shoutoutId, count));
	try {
		const count = await deps.countCheers(shoutoutId);
		await update(count);
		// another click may have landed while slack was being updated
		const latest = await deps.countCheers(shoutoutId);
		if (latest !== count) await update(latest);
	} catch (error) {
		cheerLog.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			'could not update the cheer count'
		);
	}
}
