#!/usr/bin/env bun

import { drainConsentDmBatch } from "../lib/services/slack-outreach.service";
import { drainCampaignDeliveriesBatch } from "../lib/services/slack-campaign.service";
import { prisma } from "../lib/prisma";

const consent = await drainConsentDmBatch({
  startedByUserId: "system",
  maxRows: 30,
});
const campaigns = await drainCampaignDeliveriesBatch(30);

console.log(
  `slack drain: consent ${consent.sent ?? 0} sent, ${consent.remaining ?? 0} left` +
    `${consent.error ? `, error: ${consent.error}` : ""}` +
    `; campaigns ${campaigns.sent ?? 0} sent, ${campaigns.claimed ?? 0} claimed` +
    `${campaigns.error ? `, error: ${campaigns.error}` : ""}`,
);

await prisma.$disconnect();
const featureOff = (error?: string) => error !== undefined && error.startsWith("Slack outreach is off.");
if ((consent.error && !featureOff(consent.error)) || (campaigns.error && !featureOff(campaigns.error))) {
  process.exit(1);
}