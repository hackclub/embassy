import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createLogger } from "@/lib/logger";
import type { SlackMessage } from "@/lib/slack";
import { SlackApiError, inviteToChannel, updateDm } from "@/lib/slack-api";
import {
	buildAllowedDm,
	buildDeniedDm,
	buildJoinFailedDm,
	buildJoinedDm,
	outreachAllowAction,
	outreachDenyAction,
	outreachJoinAction,
	slackOutreachFlagOn,
} from "@/lib/slack-outreach";
import { prisma } from "@/lib/prisma";
import { handleCheer } from "@/lib/shoutouts/cheer";
import { cheerAction } from "@/lib/shoutouts/cheerButton";
import { claimStampDrop } from "@/lib/services/slackStampDropClaim.service";
import { setSlackConsent } from "@/lib/services/slack-consent.service";
import {
	buildStampDropClaimedMessage,
	stampDropClaimAction,
} from "@/lib/slackStampDrop";
import {
	cancelReturn,
	confirmReturn,
	findReturnMessage,
	returnDeps
} from "@/lib/services/project-return.service";
import {
	outcomeMessage,
	projectReturnCancelAction,
	projectReturnConfirmAction
} from "@/lib/slackProjectReturn";

const interactivityLog = createLogger({ component: "slack-interactivity" });
const maxClockSkewMs = 5 * 60 * 1000;
const hexSignaturePattern = /^v0=[0-9a-f]{64}$/i;

export interface SlackBlockAction {
	userId: string;
	actionId: string;
	value: string;
	responseUrl: string;
	channelId?: string;
	messageTs?: string;
	actionTs?: string;
}

export function verifySlackSignature(input: {
	secret: string;
	timestamp: string;
	signature: string;
	body: string;
	now?: number;
}): boolean {
	if (!input.secret || !input.signature || !/^\d+$/.test(input.timestamp)) return false;

	const now = input.now ?? Date.now();
	const sentAt = Number(input.timestamp) * 1000;
	if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > maxClockSkewMs) return false;

	if (!hexSignaturePattern.test(input.signature)) return false;
	const provided = input.signature.slice(3);
	const expected = createHmac("sha256", input.secret)
		.update(`v0:${input.timestamp}:${input.body}`)
		.digest();
	return timingSafeEqual(Buffer.from(provided, "hex"), expected);
}

const payloadSchema = z.object({
	type: z.literal("block_actions"),
	user: z.object({ id: z.string().min(1) }),
	actions: z
		.array(
			z.object({
				action_id: z.string().min(1),
				value: z.string().optional(),
				action_ts: z.string().optional(),
			}),
		)
		.min(1),
	response_url: z.string().url(),
	container: z.object({ channel_id: z.string().optional() }).optional(),
	message: z.object({ ts: z.string().optional() }).optional(),
});

export function parseBlockActions(body: string): SlackBlockAction | null {
	const encoded = new URLSearchParams(body).get("payload");
	if (!encoded) return null;

	let parsed: unknown;
	try {
		parsed = JSON.parse(encoded);
	} catch {
		return null;
	}

	const result = payloadSchema.safeParse(parsed);
	if (!result.success) return null;

	const payload = result.data;
	const action = payload.actions[0];
	if (!action) return null;

	return {
		userId: payload.user.id,
		actionId: action.action_id,
		value: action.value ?? "",
		responseUrl: payload.response_url,
		channelId: payload.container?.channel_id,
		messageTs: payload.message?.ts,
		actionTs: action.action_ts,
	};
}

async function replaceMessage(
	action: SlackBlockAction,
	message: SlackMessage,
	stored: { channelId: string | null; messageTs: string | null },
): Promise<void> {
	try {
		const response = await fetch(action.responseUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ replace_original: true, ...message }),
			signal: AbortSignal.timeout(5000),
		});
		if (response.ok) return;
	} catch {
		// the response_url can expire, so fall through to chat.update
	}

	const token = process.env.SLACK_BOT_TOKEN?.trim();
	if (!token || !stored.channelId || !stored.messageTs) return;
	try {
		await updateDm(token, stored.channelId, stored.messageTs, message);
	} catch (error) {
		interactivityLog.error(
			{ err: error instanceof Error ? error.message : String(error) },
			"could not replace the outreach message",
		);
	}
}

async function updateStoredMessage(
	stored: { channelId: string | null; messageTs: string | null },
	message: SlackMessage,
): Promise<void> {
	const token = process.env.SLACK_BOT_TOKEN?.trim();
	if (!token || !stored.channelId || !stored.messageTs) return;
	try {
		await updateDm(token, stored.channelId, stored.messageTs, message);
	} catch (error) {
		interactivityLog.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			"could not update the Slack message",
		);
	}
}

async function respondEphemeral(action: SlackBlockAction, text: string): Promise<void> {
	try {
		const response = await fetch(action.responseUrl, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				response_type: "ephemeral",
				replace_original: false,
				text,
			}),
			signal: AbortSignal.timeout(5000),
		});
		if (!response.ok) {
			interactivityLog.warn(
				{ status: response.status },
				"could not respond to a Slack stamp drop claim",
			);
		}
	} catch (error) {
		interactivityLog.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			"could not respond to a Slack stamp drop claim",
		);
	}
}

async function handleStampDropClaim(action: SlackBlockAction): Promise<void> {
	const outcome = await claimStampDrop({
		dropId: action.value,
		slackId: action.userId,
		channelId: action.channelId,
		messageTs: action.messageTs,
	});

	if (outcome.kind === "claimed") {
		await replaceMessage(action, buildStampDropClaimedMessage(outcome), {
			channelId: outcome.channelId,
			messageTs: outcome.messageTs,
		});
		await respondEphemeral(
			action,
			`You claimed ${outcome.amount} stamp${outcome.amount === 1 ? "" : "s"}! Your new balance is ${outcome.balance}.`,
		);
		return;
	}

	if (outcome.kind === "alreadyClaimed") {
		if (outcome.winnerSlackId && outcome.messageTs) {
			await updateStoredMessage(
				{ channelId: outcome.channelId, messageTs: outcome.messageTs },
				buildStampDropClaimedMessage({
					amount: outcome.amount,
					winnerSlackId: outcome.winnerSlackId,
				}),
			);
		}
		const text =
			outcome.winnerSlackId === action.userId
				? "You already claimed this stamp drop."
				: outcome.winnerSlackId
					? `Too late — <@${outcome.winnerSlackId}> already claimed this drop.`
					: "Too late — this stamp drop was already claimed.";
		await respondEphemeral(action, text);
		return;
	}

	if (outcome.kind === "unlinked") {
		await respondEphemeral(
			action,
			"Link your Hack Club account to Embassy before claiming stamp drops.",
		);
		return;
	}

	if (outcome.kind === "banned") {
		await respondEphemeral(action, "That Embassy account is banned, so it can't claim stamps.");
		return;
	}

	await respondEphemeral(action, "This stamp drop is no longer available.");
}

async function markUnreachable(userId: string, code: string): Promise<void> {
	await prisma.user.update({
		where: { id: userId },
		data: { slackUnreachableAt: new Date(), slackUnreachableReason: code },
	});
}

export function isProjectReturnAction(actionId: string): boolean {
	return actionId === projectReturnConfirmAction || actionId === projectReturnCancelAction;
}

async function handleProjectReturnAction(action: SlackBlockAction): Promise<void> {
	const input = { requestId: action.value, clickerSlackId: action.userId };
	const outcome =
		action.actionId === projectReturnConfirmAction
			? await confirmReturn(input, returnDeps)
			: await cancelReturn(input, returnDeps);
	// a stranger's click or a second click leaves the message as the first one set it
	if (outcome.kind === "ignored" || outcome.kind === "used") return;

	const stored = await findReturnMessage(action.value);
	const text = outcomeMessage(
		stored?.title ?? null,
		outcome.kind,
		outcome.kind === "blocked" ? outcome.reason : undefined,
	);
	await replaceMessage(
		action,
		{ text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] },
		{ channelId: stored?.channelId ?? null, messageTs: stored?.messageTs ?? null },
	);
}

export async function handleBlockAction(action: SlackBlockAction): Promise<void> {
	if (!action.value) return;
	if (action.actionId === stampDropClaimAction) {
		await handleStampDropClaim(action);
		return;
	}
	if (isProjectReturnAction(action.actionId)) {
		await handleProjectReturnAction(action);
		return;
	}
	if (action.actionId === cheerAction) {
		await handleCheer(action);
		return;
	}
	// the route no longer checks the outreach flag, so outreach buttons are gated here
	if (!slackOutreachFlagOn()) return;

	const select = {
		id: true,
		userId: true,
		channelId: true,
		messageTs: true,
		user: { select: { slackId: true } },
	} as const;
	const outreach = await prisma.slackOutreach.findUnique({
		where: { id: action.value },
		select,
	});
	const campaignDelivery = outreach
		? null
		: await prisma.slackCampaignDelivery.findUnique({
				where: { id: action.value },
				select,
			});
	const stored = outreach ?? campaignDelivery;
	if (!stored || stored.user.slackId !== action.userId) {
		interactivityLog.warn(
			{ actionId: action.actionId },
			"ignoring a Slack action that does not match the outreach recipient",
		);
		return;
	}
	const storedChannel = { channelId: stored.channelId, messageTs: stored.messageTs };

	if (action.actionId === outreachJoinAction) {
		const token = process.env.SLACK_BOT_TOKEN?.trim();
		const channelId = process.env.SLACK_UPDATES_CHANNEL_ID?.trim();
		if (!token) return;
		if (!channelId) {
			await replaceMessage(action, buildJoinFailedDm("", stored.id), storedChannel);
			return;
		}
		try {
			await inviteToChannel(token, channelId, action.userId);
		} catch (error) {
			if (!(error instanceof SlackApiError && error.code === "already_in_channel")) {
				if (error instanceof SlackApiError && error.failureClass === "permanent") {
					await markUnreachable(stored.userId, error.code);
				}
				const joinUrl = `https://slack.com/app_redirect?channel=${encodeURIComponent(channelId)}`;
				await replaceMessage(action, buildJoinFailedDm(joinUrl, stored.id), storedChannel);
				return;
			}
		}
		await prisma.user.update({
			where: { id: stored.userId },
			data: {
				slackChannelJoinedAt: new Date(),
				slackUnreachableAt: null,
				slackUnreachableReason: null,
			},
		});
		await replaceMessage(action, buildJoinedDm(stored.id), storedChannel);
		return;
	}

	if (action.actionId === outreachDenyAction) {
		await setSlackConsent(stored.userId, "DENIED", "dm");
		await replaceMessage(action, buildDeniedDm(stored.id), storedChannel);
		return;
	}

	if (action.actionId === outreachAllowAction) {
		await setSlackConsent(stored.userId, "ALLOWED", "dm", { clearUnreachable: true });
		await replaceMessage(action, buildAllowedDm(stored.id), storedChannel);
	}
}
