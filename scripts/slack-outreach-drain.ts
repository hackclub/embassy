#!/usr/bin/env bun

import { drainConsentDmBatch } from "../lib/services/slack-outreach.service";
import { drainCampaignDeliveriesBurst } from "../lib/services/slack-campaign.service";
import { payMissedFirstStamps } from "../lib/services/firstStamps.service";
import { drainDirectDmsBatch } from "../lib/services/slack-direct.service";
import { drainChannelPostsBatch } from "../lib/services/slack-channel.service";
import {
  drainChannelInvitesBurst,
  isChannelInviteEnabled,
} from "../lib/services/slack-channel-invite.service";
import { prisma } from "../lib/prisma";

const consent = await drainConsentDmBatch({
  startedByUserId: "system",
  maxRows: 30,
});
const invites = isChannelInviteEnabled()
  ? await drainChannelInvitesBurst({ deadlineMs: 120_000 })
  : {};
const campaigns = await drainCampaignDeliveriesBurst({ deadlineMs: 10 * 60_000 });
const firstStampsPaid = await payMissedFirstStamps();
const directDms = await drainDirectDmsBatch(10);
const channelPosts = await drainChannelPostsBatch(10);

console.log(
  `slack drain: consent ${consent.sent ?? 0} sent, ${consent.remaining ?? 0} left` +
    `${consent.error ? `, error: ${consent.error}` : ""}` +
    `; invites ${invites.sent ?? 0} added, ${invites.remaining ?? 0} left` +
    `${invites.error ? `, error: ${invites.error}` : ""}` +
    `; campaigns ${campaigns.sent ?? 0} sent, ${campaigns.claimed ?? 0} claimed` +
    `${campaigns.error ? `, error: ${campaigns.error}` : ""}` +
    `; first stamps ${firstStampsPaid} paid` +
    `; direct dms ${directDms.sent ?? 0} sent, ${directDms.claimed ?? 0} claimed` +
    `${directDms.error ? `, error: ${directDms.error}` : ""}` +
    `; channel posts ${channelPosts.sent ?? 0} sent, ${channelPosts.claimed ?? 0} claimed` +
    `${channelPosts.error ? `, error: ${channelPosts.error}` : ""}`,
);

await prisma.$disconnect();
const featureOff = (error?: string) => error !== undefined && error.startsWith("Slack outreach is off.");
const failed =
  (consent.error && !featureOff(consent.error)) ||
  (invites.error && !featureOff(invites.error)) ||
  (campaigns.error && !featureOff(campaigns.error)) ||
  (directDms.error && !featureOff(directDms.error)) ||
  (channelPosts.error && !featureOff(channelPosts.error));
// the shared redis client keeps reconnecting forever when there is no redis, so exit explicitly
process.exit(failed ? 1 : 0);