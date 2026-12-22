import { beforeEach, describe, expect, mock, test } from 'bun:test';

type Delivery = {
	id: string;
	orderId: string;
	recipientEmail: string;
	eventType: string;
	status: string;
	attempts: number;
	lastAttemptAt: Date | null;
};

let rows: Delivery[] = [];
const sent: string[] = [];

type Condition = {
	status?: string;
	lastAttemptAt?: Date | null | { lt: Date };
	id?: string;
	OR?: Condition[];
};

function matches(row: Delivery, where: Condition): boolean {
	if (where.OR) return where.OR.some((condition) => matches(row, condition));
	if (where.id && row.id !== where.id) return false;
	if (where.status && row.status !== where.status) return false;
	const wanted = where.lastAttemptAt;
	if (wanted === undefined) return true;
	if (wanted === null || wanted instanceof Date) return row.lastAttemptAt === wanted;
	return row.lastAttemptAt !== null && row.lastAttemptAt < wanted.lt;
}

const emailDelivery = {
	findMany: async ({ where }: { where: Condition }) =>
		rows.filter((row) => matches(row, where)).map((row) => ({ ...row })),
	updateMany: async ({ where, data }: { where: Condition; data: Partial<Delivery> }) => {
		// a resend addresses rows by order and event, a claim by id
		const found = where.id ? rows.filter((row) => matches(row, where)) : rows;
		found.forEach((row) => Object.assign(row, data));
		return { count: found.length };
	},
	update: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
		Object.assign(rows.find((row) => row.id === where.id) as Delivery, { status: data.status });
	}
};

mock.module('../prisma', () => ({
	prisma: {
		emailDelivery,
		passportOrder: {
			findUnique: async () => ({
				id: 'order',
				recipientEmail: 'maker@example.test',
				recipientName: 'Maker',
				recipientToken: 'sealed',
				shipments: []
			})
		}
	}
}));
mock.module('../recipient-token', () => ({ revealRecipientToken: async () => 'token' }));
mock.module('../email/send', () => ({
	sendEmail: async () => ({ ok: true }),
	getProvider: () => ({
		send: async ({ to }: { to: string }) => {
			await Bun.sleep(5);
			sent.push(to);
			return { id: 'sent' };
		}
	})
}));

const { deliverOrderEmail, processEmailQueue } = await import('./email.service');

function delivery(overrides: Partial<Delivery> = {}): Delivery {
	return {
		id: 'delivery',
		orderId: 'order',
		recipientEmail: 'maker@example.test',
		eventType: 'ORDER_CREATED',
		status: 'pending',
		attempts: 0,
		lastAttemptAt: null,
		...overrides
	};
}

beforeEach(() => {
	process.env.FEATURE_EMAIL = 'true';
	sent.length = 0;
	rows = [delivery()];
});

describe('email queue', () => {
	test('two runs at once send a queued email once', async () => {
		await Promise.all([processEmailQueue(), processEmailQueue()]);
		expect(sent).toHaveLength(1);
	});

	test('a run leaves an email another run is still sending', async () => {
		rows = [delivery({ status: 'retrying', lastAttemptAt: new Date() })];
		await processEmailQueue();
		expect(sent).toHaveLength(0);
	});

	test('a claim left by a crashed run is picked up later', async () => {
		rows = [
			delivery({ status: 'retrying', lastAttemptAt: new Date(Date.now() - 60 * 60 * 1000) })
		];
		expect(await processEmailQueue()).toEqual({ sent: 1, failed: 0 });
	});

	test('a resend queued while email is off goes to the current address at once', async () => {
		rows = [
			delivery({ status: 'sent', recipientEmail: 'old@example.test', lastAttemptAt: new Date() })
		];
		process.env.FEATURE_EMAIL = 'false';
		await deliverOrderEmail('order', 'created', { resend: true });
		process.env.FEATURE_EMAIL = 'true';
		await processEmailQueue();
		expect(sent).toEqual(['maker@example.test']);
	});
});
