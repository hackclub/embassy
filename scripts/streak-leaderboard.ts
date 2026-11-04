#!/usr/bin/env bun

import { postDailyLeaderboard } from "../lib/services/streak-leaderboard-message.service";
import { applyFreeFreezes } from "../lib/services/streak-freeze.service";
import { prisma } from "../lib/prisma";

const freeFreezes = await applyFreeFreezes();
const result = await postDailyLeaderboard();

if (freeFreezes > 0) {
  console.log(`daily leaderboard: applied ${freeFreezes} free freezes`);
}

if (result.off) {
  console.log(
    "daily leaderboard: off (set SLACK_BOT_TOKEN and SLACK_CHANNEL_INVITE_CHANNEL_ID)",
  );
} else if (result.alreadyPosted) {
  console.log(`daily leaderboard: already posted for day ${result.day}`);
} else if (result.posted) {
  console.log(
    `daily leaderboard: posted ${result.entries} entries for day ${result.day}`,
  );
} else if (result.error) {
  console.error(
    `daily leaderboard: failed for day ${result.day}: ${result.error}`,
  );
} else {
  console.log(`daily leaderboard: no live streaks for day ${result.day}`);
}

await prisma.$disconnect();
process.exit(result.error ? 1 : 0);
