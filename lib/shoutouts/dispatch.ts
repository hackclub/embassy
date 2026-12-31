import type { SlackMessage } from '@/lib/slack';
import { SlackApiError, channelTerminalCodes } from '@/lib/slack-api';
import { buildShipShoutout } from './shipMessage';
import { buildStreakShoutout } from './streakMessage';

// one per cron run, so a busy hour never lands as a wave of pings
const maxPostsPerRun = 1;
const fetchLimit = 50;
const maxAttempts = 5;
const minuteMs = 60 * 1000;
const dayMs = 24 * 60 * minuteMs;
const shipExpiryMs = 3 * dayMs;
// every ship posting the moment it lands buried the channel
const shipGapMs = 10 * 60 * minuteMs;
const streakExpiryMs = 2 * dayMs;
const stuckAfterMs = 10 * minuteMs;
const heldRetryMs = 60 * minuteMs;
const retryBaseMs = 5 * minuteMs;

const slackIdPattern = /^[UW][A-Z0-9]+$/;
// slack may have posted the message even though it answered with one of these
const unclearCodes = new Set([
	'network_error',
	'no_ts',
	'internal_error',
	'fatal_error',
	'service_unavailable',
	'request_timeout'
]);
const rateLimitCodes = new Set(['ratelimited', 'rate_limited']);

export type ShoutoutRow = {
	id: string;
	kind: 'SHIP' | 'STREAK';
	userId: string;
	projectId: string | null;
	submissionId: string | null;
	shipNumber: number | null;
	streak: number | null;
	personalBest: boolean;
	attempts: number;
	createdAt: Date;
};

export type ShoutoutPerson = {
	userId: string;
	slackId: string | null;
	celebrateInSlack: boolean;
	bannedAt: Date | null;
};

export type ShipContext = {
	status: string;
	projectId: string | null;
	project: {
		title: string;
		description: string | null;
		demoUrl: string | null;
		githubUrl: string | null;
		thumbnailUrl: string | null;
		deletedAt: Date | null;
		permanentlyRejectedAt: Date | null;
		flaggedAt: Date | null;
	} | null;
	// the lead submission's maker and every teammate on the same ship
	people: ShoutoutPerson[];
};

export type ShoutoutStore = {
	failStuck: (claimedBefore: Date) => Promise<void>;
	loadDue: (now: Date, limit: number, kind: ShoutoutRow['kind']) => Promise<ShoutoutRow[]>;
	lastShipSentAt: () => Promise<Date | null>;
	expireShips: (createdBefore: Date) => Promise<void>;
	loadShip: (submissionId: string) => Promise<ShipContext | null>;
	loadPerson: (userId: string) => Promise<ShoutoutPerson | null>;
	lastStreakText: () => Promise<string | null>;
	claim: (id: string, now: Date) => Promise<boolean>;
	skip: (id: string) => Promise<void>;
	postpone: (id: string, nextAttemptAt: Date) => Promise<void>;
	markSent: (
		id: string,
		sent: { channelId: string; messageTs: string; message: SlackMessage; sentAt: Date }
	) => Promise<void>;
	markFailed: (id: string, errorCode: string) => Promise<void>;
	requeue: (
		id: string,
		retry: { attempts: number; nextAttemptAt: Date; errorCode: string }
	) => Promise<void>;
};

export type ShoutoutOptions = {
	token: string | undefined;
	channelId: string | undefined;
	store: ShoutoutStore;
	post: (
		token: string,
		channelId: string,
		message: SlackMessage,
		clientMsgId: string
	) => Promise<string>;
	now?: () => Date;
	random?: () => number;
};

export type ShoutoutResult = {
	off: boolean;
	sent: number;
	skipped: number;
	failed: number;
	requeued: number;
};

function canBeNamed(person: ShoutoutPerson): person is ShoutoutPerson & { slackId: string } {
	return (
		!person.bannedAt && person.celebrateInSlack && slackIdPattern.test(person.slackId ?? '')
	);
}

type Prepared = { message: SlackMessage } | 'skip' | 'hold';

async function prepare(
	row: ShoutoutRow,
	store: ShoutoutStore,
	now: Date,
	random: () => number
): Promise<Prepared> {
	const age = now.getTime() - row.createdAt.getTime();

	if (row.kind === 'STREAK') {
		if (age > streakExpiryMs || !row.streak) return 'skip';
		const person = await store.loadPerson(row.userId);
		if (!person || !canBeNamed(person)) return 'skip';
		return {
			message: buildStreakShoutout({
				slackId: person.slackId,
				streak: row.streak,
				personalBest: row.personalBest,
				variant: Math.floor(random() * 1000),
				previousText: await store.lastStreakText()
			})
		};
	}

	if (age > shipExpiryMs || !row.submissionId) return 'skip';
	const ship = await store.loadShip(row.submissionId);
	const project = ship?.project;
	if (!ship || !project || ship.projectId !== row.projectId) return 'skip';
	if (project.deletedAt || project.permanentlyRejectedAt) return 'skip';
	const waiting = ship.status === 'FRAUD_REVIEW';
	if (!waiting && ship.status !== 'SUBMITTED' && ship.status !== 'ACCEPTED') return 'skip';
	const submitter = ship.people.find((person) => person.userId === row.userId);
	if (!submitter || submitter.bannedAt) return 'skip';

	const named = [submitter, ...ship.people.filter((person) => person !== submitter)].filter(
		canBeNamed
	);
	if (named.length === 0) return 'skip';
	if (waiting || project.flaggedAt) return 'hold';

	const solo = named.length === 1 && named[0]?.userId === row.userId;
	return {
		message: buildShipShoutout({
			slackIds: [...new Set(named.map((person) => person.slackId))],
			title: project.title,
			description: project.description,
			demoUrl: project.demoUrl,
			githubUrl: project.githubUrl,
			thumbnailUrl: project.thumbnailUrl,
			shipNumber: solo ? row.shipNumber : null,
			random
		})
	};
}

function withoutImage(message: SlackMessage): SlackMessage | null {
	if (!message.blocks.some((block) => 'accessory' in block)) return null;
	return {
		text: message.text,
		blocks: message.blocks.map((block) => {
			const rest = { ...block };
			delete rest.accessory;
			return rest;
		})
	};
}

async function postWithImageFallback(
	options: ShoutoutOptions & { token: string; channelId: string },
	row: ShoutoutRow,
	message: SlackMessage
): Promise<{ messageTs: string; message: SlackMessage }> {
	const send = async (candidate: SlackMessage) => ({
		messageTs: await options.post(
			options.token,
			options.channelId,
			candidate,
			row.id
		),
		message: candidate
	});
	try {
		return await send(message);
	} catch (error) {
		const plain = withoutImage(message);
		const rejectedBlocks =
			error instanceof SlackApiError && /^invalid_(blocks|attachments)/.test(error.code);
		if (!plain || !rejectedBlocks) throw error;
		return send(plain);
	}
}

export async function runShoutouts(options: ShoutoutOptions): Promise<ShoutoutResult> {
	const result: ShoutoutResult = { off: false, sent: 0, skipped: 0, failed: 0, requeued: 0 };
	const token = options.token?.trim();
	const channelId = options.channelId?.trim();
	if (!token || !channelId) return { ...result, off: true };

	const { store } = options;
	const now = options.now ?? (() => new Date());
	const random = options.random ?? Math.random;

	await store.failStuck(new Date(now().getTime() - stuckAfterMs));
	await store.expireShips(new Date(now().getTime() - shipExpiryMs));
	const lastShip = await store.lastShipSentAt();
	const shipsOpen = !lastShip || now().getTime() - lastShip.getTime() >= shipGapMs;
	const rows = [
		...(shipsOpen ? await store.loadDue(now(), fetchLimit, 'SHIP') : []),
		...(await store.loadDue(now(), fetchLimit, 'STREAK'))
	];
	let posts = 0;

	for (const row of rows) {
		if (posts >= maxPostsPerRun) break;
		try {
			const prepared = await prepare(row, store, now(), random);
			if (prepared === 'skip') {
				await store.skip(row.id);
				result.skipped += 1;
				continue;
			}
			if (prepared === 'hold') {
				await store.postpone(row.id, new Date(now().getTime() + heldRetryMs));
				continue;
			}
			if (!(await store.claim(row.id, now()))) continue;
			posts += 1;

			let posted: { messageTs: string; message: SlackMessage };
			try {
				posted = await postWithImageFallback(
					{ ...options, token, channelId },
					row,
					prepared.message
				);
			} catch (error) {
				const refusal = error instanceof SlackApiError ? error : null;
				const unclear =
					!refusal ||
					unclearCodes.has(refusal.code) ||
					refusal.status === 0 ||
					refusal.status >= 500;
				const code = refusal?.code ?? 'post_error';
				const attempts = row.attempts + 1;
				if (unclear || attempts >= maxAttempts) {
					await store.markFailed(row.id, code);
					result.failed += 1;
				} else {
					const delay = Math.max(
						retryBaseMs * 2 ** (attempts - 1),
						(refusal?.retryAfterSeconds ?? 0) * 1000
					);
					await store.requeue(row.id, {
						attempts,
						nextAttemptAt: new Date(now().getTime() + delay),
						errorCode: code
					});
					result.requeued += 1;
				}
				// the next post would be refused for the same reason
				if (
					refusal &&
					(refusal.status === 429 ||
						rateLimitCodes.has(refusal.code) ||
						refusal.failureClass === 'config' ||
						channelTerminalCodes.has(refusal.code))
				) {
					break;
				}
				continue;
			}

			await store.markSent(row.id, { ...posted, channelId, sentAt: now() });
			result.sent += 1;
		} catch (error) {
			// a claimed row stays SENDING and is failed later, never posted twice
			console.error(
				`shoutout ${row.id} failed: ${error instanceof Error ? error.message : String(error)}`
			);
			result.failed += 1;
		}
	}
	return result;
}
