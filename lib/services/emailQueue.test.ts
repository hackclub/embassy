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

type Claim = {
	id: string;
	status: string;
	OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lt: Date } }];
};

let rows: Delivery[] = [];
const sent: string[] = [];

const emailDelivery = {
	findMany: async ({ where }: { where: { status: string } }) =>
		rows.filter((row) => row.status === where.status).map((row) => ({ ...row })),
	updateMany: async ({ where, data }: { where: Claim; data: Partial<Delivery> }) => {
		// a resend addresses rows by order and event, a claim by id
		if (!where.id) {
			for (const row of rows) Object.assign(row, data);
			return { count: rows.length };
		}
		const row = rows.find((candidate) => candidate.id === where.id);
		const free =
			row && (row.lastAttemptAt === null || row.lastAttemptAt < where.OR[1].lastAttemptAt.lt);
		if (!row || row.status !== where.status || !free) return { count: 0 };
		Object.assign(row, data);
		return { count: 1 };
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
		rows = [delivery({ lastAttemptAt: new Date() })];
		await processEmailQueue();
		expect(sent).toHaveLength(0);
	});

	test('a claim left by a crashed run is picked up later', async () => {
		rows = [delivery({ lastAttemptAt: new Date(Date.now() - 60 * 60 * 1000) })];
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
