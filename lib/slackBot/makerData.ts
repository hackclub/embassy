import { outcomeFor } from '@/app/(site)/me/noticeModel';
import { loadStreakStats } from '@/app/(site)/me/streak/streakStats';
import { mapOrderStateToVariant, type StatusVariant } from '@/components/console/status-variant';
import { formatCents } from '@/lib/budget';
import { makerReviewStage } from '@/lib/makerReviewStage';
import { prisma } from '@/lib/prisma';
import { getBalance } from '@/lib/services/credits.service';

// read only, and every query is scoped to the one user id passed in

const maxRows = 25;

function dayOf(date: Date): string {
	return date.toISOString().slice(0, 10);
}

export async function myStamps(userId: string) {
	return { stampsToSpend: await getBalance(userId) };
}

export async function myStreak(userId: string) {
	const stats = await loadStreakStats(userId);
	return {
		currentStreakDays: stats.current,
		longestStreakDays: stats.longest,
		freezesLeft: stats.freezes,
		hoursLogged: stats.loggedHours,
		lastSevenDays: stats.week.map((day) => ({
			day: day.dayKey,
			state: day.state
		})),
		shippedSoFar: stats.ships
	};
}

export async function myProjects(userId: string) {
	const projects = await prisma.project.findMany({
		where: {
			deletedAt: null,
			OR: [{ userId }, { members: { some: { userId } } }]
		},
		orderBy: { updatedAt: 'desc' },
		take: maxRows,
		select: {
			title: true,
			permanentlyRejectedAt: true,
			submissions: {
				orderBy: { createdAt: 'desc' },
				take: 1,
				select: {
					userId: true,
					status: true,
					ariDecision: true,
					ariPhase: true,
					creditsAwarded: true
				}
			}
		}
	});

	return {
		projects: projects.map((project) => {
			const latest = project.submissions[0];
			// that stage is not something the bot talks about, so it reads as plain "in review"
			const phase = latest?.ariPhase === 'fraud_review' ? null : latest?.ariPhase;
			const status =
				latest &&
				outcomeFor({
					submissionStatus: latest.status === 'FRAUD_REVIEW' ? 'SUBMITTED' : latest.status,
					ariDecision: latest.ariDecision,
					ariPhase: phase
				});
			const inReview = latest?.status === 'SUBMITTED' || latest?.status === 'FRAUD_REVIEW';
			const detail = inReview ? makerReviewStage(phase)?.detail : undefined;
			return {
				title: project.title,
				status: status ?? 'Not shipped yet',
				...(detail ? { detail } : {}),
				...(latest?.userId === userId && latest.creditsAwarded !== null
					? { stampsAwarded: latest.creditsAwarded }
					: {}),
				...(project.permanentlyRejectedAt ? { canShipAgain: false } : {})
			};
		})
	};
}

// same wording as the order list on the shop page
const shopStatus = {
	PENDING: 'Placed',
	FULFILLED: 'Sent',
	CANCELLED: 'Cancelled'
} as const;

const passportStatus: Record<StatusVariant, string> = {
	awaiting: 'Awaiting details',
	'in-progress': 'In progress',
	ready: 'Ready',
	transit: 'In transit',
	delivered: 'Delivered',
	cancelled: 'Cancelled',
	error: 'Error',
	pending: 'Pending',
	active: 'Active',
	inactive: 'Inactive',
	default: 'Unknown'
};

function grantNote(order: {
	status: string;
	fulfillmentMethod: string | null;
	fallbackGrantCents: number | null;
}): string | null {
	if (order.fulfillmentMethod !== 'GRANT' || order.fallbackGrantCents === null) return null;
	const amount = formatCents(order.fallbackGrantCents);
	return order.status === 'FULFILLED'
		? `We couldn't source this, so we sent you a ${amount} HCB grant to buy it yourself.`
		: `We couldn't source this, so we're sending you a ${amount} HCB grant to buy it yourself.`;
}

export async function myOrders(userId: string) {
	const [shopOrders, passportOrders] = await Promise.all([
		prisma.shopOrder.findMany({
			where: { userId },
			orderBy: { createdAt: 'desc' },
			take: maxRows,
			select: {
				id: true,
				status: true,
				quantity: true,
				fulfillmentMethod: true,
				fallbackGrantCents: true,
				createdAt: true,
				item: { select: { name: true } }
			}
		}),
		prisma.passportOrder.findMany({
			where: { recipientUserId: userId },
			orderBy: { createdAt: 'desc' },
			take: maxRows,
			select: { shopOrderId: true, currentState: true, createdAt: true }
		})
	]);

	const passportByShopOrder = new Map(passportOrders.map((order) => [order.shopOrderId, order]));
	const shopOrderIds = new Set(shopOrders.map((order) => order.id));
	const passportLabel = (state: string) => passportStatus[mapOrderStateToVariant(state)];

	return {
		orders: [
			...shopOrders.map((order) => {
				const passport = passportByShopOrder.get(order.id);
				const note = grantNote(order);
				return {
					item: order.item.name,
					quantity: order.quantity,
					orderedOn: dayOf(order.createdAt),
					status: passport ? passportLabel(passport.currentState) : shopStatus[order.status],
					...(note ? { note } : {})
				};
			}),
			...passportOrders
				.filter((order) => !order.shopOrderId || !shopOrderIds.has(order.shopOrderId))
				.map((order) => ({
					item: 'Passport',
					quantity: 1,
					orderedOn: dayOf(order.createdAt),
					status: passportLabel(order.currentState)
				}))
		].sort((first, second) => second.orderedOn.localeCompare(first.orderedOn))
	};
}
