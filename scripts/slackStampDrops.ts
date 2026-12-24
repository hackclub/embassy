#!/usr/bin/env bun

import { prisma } from '../lib/prisma';
import { runStampDrops } from '../lib/services/slackStampDrop.service';

const result = await runStampDrops();
console.log(
	result.off
		? 'slack stamp drops: off'
		: `slack stamp drops: ${result.posted} posted, ${result.requeued} requeued, ${result.failed} failed${result.error ? `, error: ${result.error}` : ''}`
);

await prisma.$disconnect();
process.exit(result.off || !result.error ? 0 : 1);
