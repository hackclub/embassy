import { beforeEach, describe, expect, it, mock } from 'bun:test';
import * as React from 'react';

type Form = React.ReactElement<{
	action?: unknown;
	onSubmit?: (event: unknown) => void;
	ref?: React.RefObject<unknown>;
}>;

let actionState: { ok?: string | boolean; error?: string; saved?: boolean } | undefined;
let effects: (() => void)[];
const dispatch = mock<(data: unknown) => void>(() => undefined);
const reset = mock(() => undefined);

mock.module('react', () => ({
	...React,
	useActionState: () => [actionState, dispatch, false],
	useState: (value: unknown) => [value, () => undefined],
	useEffect: (effect: () => void) => effects.push(effect),
	useRef: () => ({ current: { reset } }),
	startTransition: (run: () => void) => run()
}));

for (const actions of [
	'@/app/actions/admin',
	'@/app/actions/admin-projects',
	'@/app/actions/org',
	'@/app/actions/profileTags',
	'@/app/(admin)/admin/orders/[id]/actions'
]) {
	mock.module(actions, () => ({
		addOrganizerAction: dispatch,
		issuePassportAdminAction: dispatch,
		decideJournalReviewAction: dispatch,
		createOrderAction: dispatch,
		createTagAction: dispatch,
		createShipmentAction: dispatch,
		updateOrderDetailsAction: dispatch
	}));
}

class SubmittedData {
	constructor(
		readonly form: unknown,
		readonly submitter: unknown
	) {}
}
globalThis.FormData = SubmittedData as unknown as typeof FormData;

async function load(path: string) {
	return (await import(path)).default as (props: object) => Form;
}

const keeping = {
	journalDecision: {
		path: '@/app/(admin)/admin/journals/JournalDecisionForm',
		props: {
			submissionId: 'one',
			claimedHours: 2,
			creditsPerHour: 1,
			reviewOn: true,
			teammates: []
		}
	},
	orderEdit: {
		path: '@/app/(admin)/admin/orders/[id]/OrderEditForm',
		props: {
			orderId: 'one',
			canViewName: false,
			recipientName: '',
			recipientEmail: '',
			note: ''
		}
	}
};

const clearing = {
	shipment: { path: '@/app/(admin)/admin/orders/[id]/ShipmentForm', props: { orderId: 'one' } },
	createOrder: { path: '@/app/(dashboard)/dashboard/CreateOrderForm', props: { orgId: 'one' } },
	issuePassport: { path: '@/app/(admin)/admin/IssuePassportAdminForm', props: { orgs: [] } },
	addOrganizer: { path: '@/app/(admin)/admin/AddOrganizerForm', props: {} },
	createTag: { path: '@/app/(admin)/admin/profileTags/CreateTagForm', props: {} }
};

beforeEach(() => {
	actionState = undefined;
	effects = [];
	dispatch.mockClear();
	reset.mockClear();
});

describe('forms that keep what was typed', () => {
	for (const [name, { path, props }] of Object.entries({ ...keeping, ...clearing })) {
		it(`${name} saves without letting react reset the form`, async () => {
			const form = (await load(path))(props);
			const preventDefault = mock(() => undefined);
			const currentTarget = {};
			form.props.onSubmit?.({
				preventDefault,
				currentTarget,
				nativeEvent: { submitter: 'button' }
			});
			expect(preventDefault).toHaveBeenCalled();
			expect(dispatch).toHaveBeenCalledWith(new SubmittedData(currentTarget, 'button'));
			// still there for a submit before the page has hydrated
			expect(form.props.action).toBe(dispatch);
		});
	}

	for (const [name, { path, props }] of Object.entries(clearing)) {
		it(`${name} empties only after a save that worked`, async () => {
			const component = await load(path);
			actionState = { error: 'no' };
			component(props);
			effects.forEach((effect) => effect());
			expect(reset).not.toHaveBeenCalled();

			effects = [];
			actionState = { ok: 'saved' };
			component(props);
			effects.forEach((effect) => effect());
			expect(reset).toHaveBeenCalledTimes(1);
		});
	}

	it('shipment empties when it was saved but a later step failed', async () => {
		const component = await load(clearing.shipment.path);
		actionState = { error: 'saved, but the order did not move', saved: true };
		component(clearing.shipment.props);
		effects.forEach((effect) => effect());
		expect(reset).toHaveBeenCalledTimes(1);
	});
});

describe('new order message', () => {
	async function shownOk(state: typeof actionState) {
		actionState = state;
		const form = (await load(clearing.createOrder.path))(clearing.createOrder.props);
		const children = React.Children.toArray(
			(form.props as { children?: React.ReactNode }).children
		) as React.ReactElement<{ ok?: string; error?: string }>[];
		return children.find((child) => 'error' in child.props)?.props.ok;
	}

	it('does not claim an order was created when the save failed', async () => {
		expect(await shownOk({ error: 'Enter a valid email' })).toBeUndefined();
	});

	it('says so when the order was created', async () => {
		expect(await shownOk({ ok: true })).toContain('Order created');
	});
});
