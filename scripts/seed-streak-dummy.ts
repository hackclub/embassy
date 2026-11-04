#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { dayKeyUTC, STREAK_DAY_SECONDS } from "../lib/daily-streak";

const host = process.env.DATABASE_URL ?? "";
if (!/(localhost|127\.0\.0\.1)/.test(host)) {
  console.error(
    "seed-streak-dummy: DATABASE_URL does not point at localhost. Refusing.",
  );
  process.exit(1);
}

async function main() {
  const users = await prisma.user.findMany({
    select: { id: true, email: true },
  });
  console.log("Found", users.length, "users");

  const now = new Date();
  const today = dayKeyUTC(now);

  // Days to add: 7 days including today (to create a streak)
  const daysToAdd = 7;

  for (const user of users) {
    const userId = user.id;
    const email = user.email ?? "";

    console.log(`\nProcessing ${email} (${userId})..`);

    for (let i = 0; i < daysToAdd; i++) {
      const day = dayKeyUTC(new Date(now.getTime() - i * 24 * 60 * 60 * 1000));
      const seconds = STREAK_DAY_SECONDS; // 1 hour = 3600 seconds

      // 1. Add HackatimeDay entry
      const existingHd = await prisma.hackatimeDay.findFirst({
        where: { userId, day },
      });

      if (!existingHd) {
        await prisma.hackatimeDay.create({
          data: {
            userId,
            day,
            hackatimeUid: "dummy-" + userId,
            seconds,
            syncedAt: now,
          },
        });
        console.log(`  Added hackatime ${day} - ${seconds}s`);
      } else {
        console.log(`  hackatime ${day} already exists`);
      }

      // 2. Add JournalEntry for the same day (so it qualifies for streaks)
      const existingJe = await prisma.journalEntry.findFirst({
        where: { userId, entryDate: new Date(day + "T00:00:00.000Z") },
      });

      if (!existingJe) {
        await prisma.journalEntry.create({
          data: {
            userId,
            title: "Dummy streak entry",
            content: "Dummy content for streak testing",
            entryDate: new Date(day + "T00:00:00.000Z"),
            capturedSeconds: seconds,
            projectId: null,
          },
        });
        console.log(`  Added journal ${day}`);
      } else {
        console.log(`  journal ${day} already exists`);
      }
    }
  }

  console.log("\nDone! Run 'bun run streak:leaderboard' to check the leaderboard.");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});