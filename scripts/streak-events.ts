#!/usr/bin/env bun

import { runStreakEvents } from "../lib/services/streak-events.service";
import { applyFreeFreezes } from "../lib/services/streak-freeze.service";
import { prisma } from "../lib/prisma";

const freeFreezes = await applyFreeFreezes();
const result = await runStreakEvents();

console.log(
  `streak events: free freezes ${freeFreezes}, ${result.off ? "slack off" : ""} ` +
    `celebrations ${result.celebrations.posted} posted, ${result.celebrations.failed} failed, ` +
    `${result.celebrations.skipped} skipped; reminders ` +
    `${result.reminders.due ? "due" : "not due"}, ${result.reminders.queued} queued, ` +
    `${result.reminders.failed} failed, ${result.reminders.skipped} skipped`,
);

await prisma.$disconnect();
process.exit(0);
