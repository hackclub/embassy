import { docs } from '@/lib/docs';
import { guides } from '@/lib/guides';
import { prisma } from '@/lib/prisma';
import { createEmbassyTools, embassyTools } from '@/lib/slack-ai-embassy';
import { createSlackTools, slackTools } from '@/lib/slack-ai-tools';
import { myOrders, myProjects, myStamps, myStreak } from './makerData';
import { findShopItems, readGuide } from './publicData';
import type { ToolDefinition } from './types';

const noArgs = { type: 'object', properties: {}, additionalProperties: false };
const channel = { type: 'string', description: '#name or channel ID' };
const days = { type: 'integer', minimum: 1, maximum: 30 };

// no own-data tool takes an argument: the person comes from the signed event alone
const ownDataTools = {
	my_stamps: { read: myStamps, description: "The sender's own stamp balance." },
	my_streak: {
		read: myStreak,
		description: "The sender's own streak, freezes, logged hours and shipped totals."
	},
	my_projects: {
		read: myProjects,
		description: "The sender's own projects and their review status."
	},
	my_orders: {
		read: myOrders,
		description: "The sender's own shop and passport orders."
	}
};

const readable = [...docs, ...guides];

const publicTools = { shop_items: findShopItems, read_guide: readGuide };

export const publicDefinitions: ToolDefinition[] = [
	{
		type: 'function',
		function: {
			name: 'shop_items',
			description:
				'Items in the Embassy shop right now, cheapest first, with their price in stamps. Leave search out for all of them.',
			parameters: {
				type: 'object',
				properties: { search: { type: 'string', description: 'words from the item name' } },
				additionalProperties: false
			}
		}
	},
	{
		type: 'function',
		function: {
			name: 'read_guide',
			description: `The full text of one Embassy docs page or guide. ${readable.map(({ slug, title }) => `${slug}: ${title}`).join('; ')}`,
			parameters: {
				type: 'object',
				properties: { slug: { type: 'string', enum: readable.map(({ slug }) => slug) } },
				required: ['slug'],
				additionalProperties: false
			}
		}
	}
];

const adminParameters: Record<string, Record<string, unknown>> = {
	slack_channel_stats: { channel, days },
	slack_channel_history: {
		channel,
		days,
		limit: { type: 'integer', minimum: 1, maximum: 100 }
	},
	slack_channel_members: { channel },
	slack_user_info: { user: { type: 'string', description: 'Slack user ID' } }
};

const adminTools = [...slackTools, ...embassyTools];

export const ownDataDefinitions: ToolDefinition[] = Object.entries(ownDataTools).map(
	([name, tool]) => ({
		type: 'function',
		function: { name, description: tool.description, parameters: noArgs }
	})
);

export const adminDefinitions: ToolDefinition[] = adminTools.map((tool) => {
	const properties = adminParameters[tool.name] ?? {};
	return {
		type: 'function',
		function: {
			name: tool.name,
			description: tool.description,
			parameters: {
				type: 'object',
				properties,
				required: Object.keys(properties).filter((key) => key === 'channel' || key === 'user')
			}
		}
	};
});

async function isSuperadmin(slackId: string): Promise<boolean> {
	const user = await prisma.user.findUnique({
		where: { slackId },
		select: { role: true }
	});
	return user?.role === 'SUPERADMIN';
}

export interface Sender {
	userId: string;
	isDm?: boolean;
}

export async function offeredTools(sender: Sender): Promise<ToolDefinition[]> {
	const admin = await isSuperadmin(sender.userId).catch(() => false);
	return [
		...publicDefinitions,
		...(sender.isDm ? ownDataDefinitions : []),
		...(admin ? adminDefinitions : [])
	];
}

function staffTools(token: string, isDm: boolean) {
	// an answer in a channel is read by everyone there
	const slack = createSlackTools({ token, publicOnly: !isDm });
	const embassy = createEmbassyTools({
		countsByStatus: async () => {
			const rows = await prisma.submission.groupBy({
				by: ['status'],
				_count: { _all: true }
			});
			return rows.map((row) => ({
				status: row.status,
				count: row._count._all
			}));
		},
		oldestQueuedAt: async () => {
			const row = await prisma.submission.findFirst({
				where: { status: 'SUBMITTED' },
				orderBy: { createdAt: 'asc' },
				select: { createdAt: true }
			});
			return row?.createdAt ?? null;
		}
	});
	return (name: string, args: Record<string, unknown>) =>
		name.startsWith('embassy_') ? embassy.run(name) : slack.run(name, args);
}

export function createToolRunner(
	token: string,
	sender: Sender,
	runAdminTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>
) {
	const run = runAdminTool ?? staffTools(token, sender.isDm === true);

	return async (name: string, args: Record<string, unknown>): Promise<unknown> => {
		if (Object.hasOwn(ownDataTools, name)) {
			// checked again here: a model can call a tool it was never offered
			if (!sender.isDm) {
				return { error: 'I only show your own details in a direct message.' };
			}
			const user = await prisma.user.findUnique({
				where: { slackId: sender.userId },
				select: { id: true, bannedAt: true }
			});
			if (!user || user.bannedAt) {
				return {
					error: 'No Embassy account can be shown for this Slack user.'
				};
			}
			return ownDataTools[name as keyof typeof ownDataTools].read(user.id);
		}

		if (Object.hasOwn(publicTools, name)) {
			return publicTools[name as keyof typeof publicTools](args);
		}

		if (!adminTools.some((tool) => tool.name === name)) return { error: 'unknown_tool' };
		// the role is read from the database before every single call
		if (!(await isSuperadmin(sender.userId))) {
			throw new Error('Tool access requires an Embassy superadmin.');
		}
		return run(name, args);
	};
}
