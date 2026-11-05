#!/usr/bin/env bun

import { syncAirtableHours, syncHcb } from "../lib/services/budget.service";
import { postBudgetReminder } from "../lib/services/budgetReminder.service";
import { prisma } from "../lib/prisma";

const hcb = await syncHcb();
console.log(hcb.ok ? `budget: hcb ${hcb.created} new, ${hcb.updated} refreshed` : `budget: hcb skipped (${hcb.error})`);

const airtable = await syncAirtableHours();
console.log(
  airtable.ok
    ? `budget: airtable ${airtable.hours}h across ${airtable.records} records`
    : `budget: airtable skipped (${airtable.error})`,
);

const reminder = await postBudgetReminder();
if (reminder.off) {
  console.log("budget: slack reminder off (set SLACK_BOT_TOKEN and SLACK_BUDGET_CHANNEL_ID)");
} else if ("alreadyPosted" in reminder) {
  console.log(`budget: reminder already posted for ${reminder.day}`);
} else if ("error" in reminder) {
  console.error(`budget: reminder failed for ${reminder.day}: ${reminder.error}`);
} else {
  console.log(`budget: reminder posted for ${reminder.day}`);
}

await prisma.$disconnect();
process.exit(!reminder.off && "error" in reminder ? 1 : 0);
