import type { CommunityGoal, Role } from '@/generated/prisma/client';
import type { AdminGoal, GoalState, GoalSummary, MakerGoal } from '@/lib/communityGoalTypes';
import { dayKeyUTC } from '@/lib/daily-streak';
import { hasPIIAccess } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import { lockWhere } from './goalLock';
import { nameSelectFor, slackNamesFor, viewerName } from '@/lib/viewerNames';

const totalCacheMs = 60_000;
const showAfterEndDays = 3;

type GoalTotals = { logged: number; shipped: number };
const totalCache = new Map<string, { at: number; totals: GoalTotals }>();

type GoalRow = CommunityGoal & {
	item: { name: string; imageUrl: string | null; isActive: boolean } | null;
};

const itemSelect = { select: { name: true, imageUrl: true, isActive: true } } as const;

export function dayDate(day: string): Date {
	return new Date(`${day}T00:00:00.000Z`);
}

export function addDays(day: string, count: number): string {
	const date = dayDate(day);
	date.setUTCDate(date.getUTCDate() + count);
	return dayKeyUTC(date);
}

export function clearGoalTotalCache(): void {
	totalCache.clear();
}

// the uid join drops rows left over from a previously linked hackatime account
async function sumSeconds(startsOn: string, endsOn: string, userId?: string): Promise<number> {
	const onlyUser = userId ?? null;
	const rows = await prisma.$queryRaw<{ seconds: bigint | number }[]>`
		SELECT COALESCE(SUM(days."seconds"), 0) AS seconds
		FROM "HackatimeDay" days
		JOIN "User" maker ON maker."id" = days."userId" AND maker."hackatimeUid" = days."hackatimeUid"
		WHERE days."day" >= ${startsOn} AND days."day" <= ${endsOn}
			AND maker."bannedAt" IS NULL
			AND (${onlyUser}::text IS NULL OR maker."id" = ${onlyUser}::text)`;
	return Number(rows[0]?.seconds ?? 0);
}

// waiting ships count so a slow review cannot lose the goal, but only with measured hours:
// journal hours are typed in by the maker, so they wait for approval
async function sumShippedSeconds(
	startsOn: string,
	endsOn: string,
	userId?: string
): Promise<number> {
	const onlyUser = userId ?? null;
	const rows = await prisma.$queryRaw<{ hours: number }[]>`
		SELECT COALESCE(SUM(GREATEST(0, COALESCE(
			ship."ariApprovedHours", ship."hackatimeHours", 0
		))), 0)::float8 AS hours
		FROM "Submission" ship
		JOIN "User" maker ON maker."id" = ship."userId"
		WHERE ship."createdAt" >= ${startsOn}::timestamp
			AND ship."createdAt" < ${addDays(endsOn, 1)}::timestamp
			AND ship."status" NOT IN ('DRAFT', 'REJECTED')
			AND maker."bannedAt" IS NULL
			AND (${onlyUser}::text IS NULL OR maker."id" = ${onlyUser}::text)`;
	return Math.round(Number(rows[0]?.hours ?? 0) * 3600);
}

async function sumTotals(
	goal: Pick<GoalSummary, 'startsOn' | 'endsOn' | 'targetShippedHours'>,
	userId?: string
): Promise<GoalTotals> {
	const [logged, shipped] = await Promise.all([
		sumSeconds(goal.startsOn, goal.endsOn, userId),
		goal.targetShippedHours === null
			? 0
			: sumShippedSeconds(goal.startsOn, goal.endsOn, userId)
	]);
	return { logged, shipped };
}

async function totalsFor(
	goal: Pick<GoalSummary, 'startsOn' | 'endsOn' | 'targetShippedHours'>,
	now: Date
): Promise<GoalTotals> {
	const key = `${goal.startsOn}:${goal.endsOn}:${goal.targetShippedHours !== null}`;
	const cached = totalCache.get(key);
	if (cached && now.getTime() - cached.at < totalCacheMs) return cached.totals;
	const totals = await sumTotals(goal);
	totalCache.set(key, { at: now.getTime(), totals });
	return totals;
}

function stateOf(goal: CommunityGoal, today: string): GoalState {
	if (goal.canceledAt) return 'canceled';
	if (goal.reachedAt) return 'reached';
	if (today < dayKeyUTC(goal.startsOn)) return 'upcoming';
	return today <= dayKeyUTC(goal.endsOn) ? 'running' : 'missed';
}

async function summarise(goal: GoalRow, now: Date): Promise<GoalSummary> {
	const startsOn = dayKeyUTC(goal.startsOn);
	const endsOn = dayKeyUTC(goal.endsOn);
	const today = dayKeyUTC(now);
	const { targetShippedHours } = goal;
	const totals =
		today < startsOn
			? { logged: 0, shipped: 0 }
			: await totalsFor({ startsOn, endsOn, targetShippedHours }, now);
	const targetsMet =
		totals.logged >= goal.targetHours * 3600 &&
		(targetShippedHours === null || totals.shipped >= targetShippedHours * 3600);
	let state = stateOf(goal, today);
	if ((state === 'running' || state === 'missed') && targetsMet) {
		const stamped = await prisma.communityGoal.updateMany({
			where: { id: goal.id, reachedAt: null, canceledAt: null },
			data: { reachedAt: now }
		});
		if (stamped.count > 0) state = 'reached';
	}
	return {
		id: goal.id,
		title: goal.title,
		itemId: goal.itemId,
		itemName: goal.item?.name ?? null,
		itemImageUrl: goal.item?.imageUrl ?? null,
		itemIsActive: goal.item?.isActive ?? false,
		targetHours: goal.targetHours,
		targetShippedHours,
		locksItem: goal.locksItem,
		startsOn,
		endsOn,
		state,
		totalSeconds: totals.logged,
		shippedSeconds: totals.shipped
	};
}

export async function getGoal(id: string, now: Date = new Date()): Promise<GoalSummary | null> {
	const goal = await prisma.communityGoal.findUnique({
		where: { id },
		include: { item: itemSelect }
	});
	return goal ? summarise(goal, now) : null;
}

async function recentGoals(now: Date, itemId?: string): Promise<GoalSummary[]> {
	const goals = await prisma.communityGoal.findMany({
		where: {
			canceledAt: null,
			endsOn: { gte: dayDate(addDays(dayKeyUTC(now), -showAfterEndDays)) },
			...(itemId ? { itemId } : {})
		},
		include: { item: itemSelect },
		orderBy: { createdAt: 'desc' }
	});
	return Promise.all(goals.map((goal) => summarise(goal, now)));
}

function isOpen(goal: GoalSummary): boolean {
	return goal.state === 'upcoming' || goal.state === 'running';
}

export async function getMakerGoal(
	viewerId: string,
	itemId?: string,
	now: Date = new Date()
): Promise<MakerGoal | null> {
	const goals = await recentGoals(now, itemId);
	const goal = goals.find(isOpen) ?? goals[0];
	if (!goal) return null;
	const viewer =
		goal.state === 'upcoming' ? { logged: 0, shipped: 0 } : await sumTotals(goal, viewerId);
	return { ...goal, viewerSeconds: viewer.logged, viewerShippedSeconds: viewer.shipped };
}

export async function getShopGoalItemId(now: Date = new Date()): Promise<string | null> {
	const goals = await recentGoals(now);
	return goals.find(isOpen)?.itemId ?? null;
}

export async function getLockedItemIds(now: Date = new Date()): Promise<Set<string>> {
	// stamps a goal that just passed its target so its item opens right away
	await recentGoals(now);
	const goals = await prisma.communityGoal.findMany({
		where: { ...lockWhere(now), itemId: { not: null } },
		select: { itemId: true }
	});
	return new Set(goals.flatMap((goal) => goal.itemId ?? []));
}

export async function unlockMissedGoalItem(id: string): Promise<boolean> {
	const changed = await prisma.communityGoal.updateMany({
		where: { id, locksItem: true, canceledAt: null, reachedAt: null },
		data: { locksItem: false }
	});
	return changed.count > 0;
}

export async function listAdminGoals(
	viewerRole: Role,
	now: Date = new Date()
): Promise<AdminGoal[]> {
	const canViewNames = hasPIIAccess(viewerRole);
	const goals = await prisma.communityGoal.findMany({
		include: { item: itemSelect, createdBy: { select: nameSelectFor(canViewNames) } },
		orderBy: { createdAt: 'desc' },
		take: 50
	});
	const slackNames = await slackNamesFor(goals.map((goal) => goal.createdBy.slackId));
	return Promise.all(
		goals.map(async (goal) => ({
			...(await summarise(goal, now)),
			createdByName: viewerName(goal.createdBy, slackNames, canViewNames)
		}))
	);
}

export async function listGoalItems(): Promise<{ id: string; name: string }[]> {
	return prisma.shopItem.findMany({
		where: { isActive: true },
		select: { id: true, name: true },
		orderBy: { name: 'asc' }
	});
}

export type NewGoal = {
	title: string;
	itemId: string;
	targetHours: number;
	targetShippedHours: number | null;
	locksItem: boolean;
	startsOn: string;
	endsOn: string;
	createdById: string;
};

// returns null when another goal is already upcoming or running
export async function createGoal(input: NewGoal, now: Date = new Date()) {
	// stamps a goal that already passed its target so it stops counting as open
	await recentGoals(now);
	return prisma.$transaction(async (tx) => {
		await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('embassy:communityGoal'))`;
		const open = await tx.communityGoal.findFirst({
			where: { canceledAt: null, reachedAt: null, endsOn: { gte: dayDate(dayKeyUTC(now)) } },
			select: { id: true }
		});
		if (open) return null;
		return tx.communityGoal.create({
			data: { ...input, startsOn: dayDate(input.startsOn), endsOn: dayDate(input.endsOn) }
		});
	});
}

// false when the goal was reached, canceled or ran out in the meantime
export async function changeOpenGoal(
	id: string,
	data: {
		title?: string;
		targetHours?: number;
		targetShippedHours?: number | null;
		locksItem?: boolean;
		endsOn?: Date;
		canceledAt?: Date;
	},
	now: Date = new Date()
): Promise<boolean> {
	const changed = await prisma.communityGoal.updateMany({
		where: {
			id,
			canceledAt: null,
			reachedAt: null,
			endsOn: { gte: dayDate(dayKeyUTC(now)) }
		},
		data
	});
	return changed.count > 0;
}
