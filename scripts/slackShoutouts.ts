#!/usr/bin/env bun

import { prisma } from '../lib/prisma';
import { runShoutouts } from '../lib/shoutouts/dispatch';
import { prismaShoutoutStore } from '../lib/shoutouts/store';
import { postMessage } from '../lib/slack-api';

const result = await runShoutouts({
	token: process.env.SLACK_BOT_TOKEN,
	channelId: process.env.SLACK_SHOUTOUTS_CHANNEL_ID,
	store: prismaShoutoutStore,
	post: postMessage
});

console.log(
	result.off
		? 'slack shoutouts: off'
		: `slack shoutouts: ${result.sent} sent, ${result.skipped} skipped, ${result.requeued} requeued, ${result.failed} failed`
);

await prisma.$disconnect();
process.exit(0);
