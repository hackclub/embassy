'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { auditLog } from '@/lib/audit';
import { noGoalItem } from '@/lib/communityGoalTypes';
import { dayKeyUTC } from '@/lib/daily-streak';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import {
	addDays,
	changeOpenGoal,
	createGoal,
	dayDate,
	getGoal,
	unlockMissedGoalItem
} from '@/lib/services/communityGoal.service';
import { ShopAdminError, updateShopItem } from '@/lib/services/shop-admin.service';
import type { AdminFormState } from './admin';

const notAllowed = 'Only admins can manage community goals.';
const notOpen = 'This goal is already over, so it cannot be changed.';

const title = z.string().trim().min(1, 'Give the goal a title.').max(80, 'That title is too long.');
const targetHours = z.coerce
	.number('Enter the hours as a number.')
	.int('Use whole hours.')
	.min(1, 'Set at least 1 hour.')
	.max(1_000_000, 'That is too many hours.');
// left blank when the goal only asks for logged hours
const targetShippedHours = z.preprocess(
	(value) => (typeof value === 'string' && value.trim() !== '' ? value : null),
	targetHours.nullable()
);
const day = z
	.string()
	.refine(
		(value) =>
			/^\d{4}-\d{2}-\d{2}$/.test(value) &&
			!Number.isNaN(dayDate(value).getTime()) &&
			dayKeyUTC(dayDate(value)) === value,
		'Pick a real day.'
	);
// an unticked checkbox is left out of the form
const locksItem = z.preprocess((value) => value === 'on', z.boolean());
const id = z.string().min(1, 'Goal not found.');

const createSchema = z.object({
	title,
	itemId: z.string().min(1, 'Pick a shop item.'),
	targetHours,
	targetShippedHours,
	locksItem,
	startsOn: day,
	lengthDays: z.coerce
		.number('Enter the length in days.')
		.int('Use whole days.')
		.min(1, 'A goal lasts at least 1 day.')
		.max(365, 'A goal lasts at most a year.')
});
const updateSchema = z.object({ id, title, targetHours, targetShippedHours, locksItem, endsOn: day });
const idSchema = z.object({ id });

async function requireAdmin() {
	const actor = await getCurrentUserWithRole();
	if (!actor) redirect('/api/auth/signin?callbackUrl=/admin/goals');
	return hasRole(actor.role, 'ADMIN') ? actor : null;
}

function firstIssue(error: z.ZodError): AdminFormState {
	return { error: error.issues[0]?.message ?? 'Check the form and try again.' };
}

function refresh() {
	revalidatePath('/admin/goals');
	revalidatePath('/me');
	revalidatePath('/me/shop', 'layout');
}

async function audit(
	actorId: string,
	goalId: string,
	action: string,
	description: string,
	values: { beforeValue?: unknown; afterValue?: unknown } = {}
) {
	await auditLog({
		entityType: 'CommunityGoal',
		entityId: goalId,
		action,
		actor: actorId,
		actorType: 'ADMIN',
		description,
		...values
	});
}

export async function createGoalAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await requireAdmin();
	if (!actor) return { error: notAllowed };
	const parsed = createSchema.safeParse(Object.fromEntries(formData));
	if (!parsed.success) return firstIssue(parsed.error);

	const { lengthDays, ...fields } = parsed.data;
	const hasItem = fields.itemId !== noGoalItem;
	const input = {
		...fields,
		itemId: hasItem ? fields.itemId : null,
		locksItem: hasItem && fields.locksItem
	};
	const endsOn = addDays(input.startsOn, lengthDays - 1);
	if (endsOn < dayKeyUTC(new Date())) return { error: 'That goal would already be over.' };
	if (input.itemId !== null) {
		const item = await prisma.shopItem.findUnique({
			where: { id: input.itemId },
			select: { isActive: true }
		});
		if (!item?.isActive) return { error: 'Pick an item that is in the shop.' };
	}

	const goal = await createGoal({ ...input, endsOn, createdById: actor.id });
	if (!goal) {
		return { error: 'Another goal is already upcoming or running. Cancel it or wait for it.' };
	}
	await audit(actor.id, goal.id, 'COMMUNITY_GOAL_CREATED', `Community goal "${goal.title}" set`, {
		afterValue: { ...input, endsOn }
	});
	refresh();
	return { ok: 'Goal created.' };
}

export async function updateGoalAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await requireAdmin();
	if (!actor) return { error: notAllowed };
	const parsed = updateSchema.safeParse(Object.fromEntries(formData));
	if (!parsed.success) return firstIssue(parsed.error);

	const { id: goalId, endsOn, ...fields } = parsed.data;
	const goal = await getGoal(goalId);
	if (!goal) return { error: 'Goal not found.' };
	const changes = { ...fields, locksItem: goal.itemId !== null && fields.locksItem };
	if (endsOn < goal.startsOn || endsOn < dayKeyUTC(new Date())) {
		return { error: 'The end day cannot be before the start day or in the past.' };
	}
	if (!(await changeOpenGoal(goalId, { ...changes, endsOn: dayDate(endsOn) }))) {
		return { error: notOpen };
	}
	await audit(
		actor.id,
		goalId,
		'COMMUNITY_GOAL_UPDATED',
		`Community goal "${changes.title}" edited`,
		{
			beforeValue: {
				title: goal.title,
				targetHours: goal.targetHours,
				targetShippedHours: goal.targetShippedHours,
				locksItem: goal.locksItem,
				endsOn: goal.endsOn
			},
			afterValue: { ...changes, endsOn }
		}
	);
	refresh();
	return { ok: 'Goal saved.' };
}

export async function cancelGoalAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await requireAdmin();
	if (!actor) return { error: notAllowed };
	const parsed = idSchema.safeParse(Object.fromEntries(formData));
	if (!parsed.success) return firstIssue(parsed.error);

	const goal = await getGoal(parsed.data.id);
	if (!goal) return { error: 'Goal not found.' };
	if (!(await changeOpenGoal(goal.id, { canceledAt: new Date() }))) return { error: notOpen };
	await audit(
		actor.id,
		goal.id,
		'COMMUNITY_GOAL_CANCELED',
		`Community goal "${goal.title}" canceled`
	);
	refresh();
	return { ok: 'Goal canceled.' };
}

export async function takeGoalItemOutOfShopAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await requireAdmin();
	if (!actor) return { error: notAllowed };
	const parsed = idSchema.safeParse(Object.fromEntries(formData));
	if (!parsed.success) return firstIssue(parsed.error);

	const goal = await getGoal(parsed.data.id);
	if (!goal) return { error: 'Goal not found.' };
	if (goal.state !== 'missed') return { error: 'Only a missed goal can take its item out.' };
	if (!goal.itemId) return { error: 'This goal has no shop item.' };
	if (!goal.itemIsActive) return { ok: 'That item is already out of the shop.' };
	try {
		// not the visibility toggle: a double click would put the item back
		await updateShopItem(actor, goal.itemId, { isActive: false });
	} catch (error) {
		if (error instanceof ShopAdminError) return { error: error.message };
		throw error;
	}
	await audit(
		actor.id,
		goal.id,
		'COMMUNITY_GOAL_ITEM_REMOVED',
		`Took "${goal.itemName}" out of the shop after a missed goal`
	);
	refresh();
	return { ok: 'The item is out of the shop.' };
}

export async function openGoalItemAgainAction(
	_prev: AdminFormState,
	formData: FormData
): Promise<AdminFormState> {
	const actor = await requireAdmin();
	if (!actor) return { error: notAllowed };
	const parsed = idSchema.safeParse(Object.fromEntries(formData));
	if (!parsed.success) return firstIssue(parsed.error);

	const goal = await getGoal(parsed.data.id);
	if (!goal) return { error: 'Goal not found.' };
	if (goal.state !== 'missed') return { error: 'Only a missed goal needs this.' };
	if (!(await unlockMissedGoalItem(goal.id))) return { ok: 'People can already buy it.' };
	await audit(
		actor.id,
		goal.id,
		'COMMUNITY_GOAL_ITEM_UNLOCKED',
		`Opened "${goal.itemName}" again after a missed goal`
	);
	refresh();
	return { ok: 'People can buy it again.' };
}
