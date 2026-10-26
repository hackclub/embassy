#!/usr/bin/env bun

import { runStreakEvents } from "../lib/services/streak-events.service";
import { prisma } from "../lib/prisma";

const result = await runStreakEvents();

console.log(
  `streak events: ${result.off ? "slack off" : ""} ` +
    `celebrations ${result.celebrations.posted} posted, ${result.celebrations.failed} failed, ` +
    `${result.celebrations.skipped} skipped; reminders ` +
    `${result.reminders.due ? "due" : "not due"}, ${result.reminders.queued} queued, ` +
    `${result.reminders.failed} failed, ${result.reminders.skipped} skipped`,
);

await prisma.$disconnect();
process.exit(0);
