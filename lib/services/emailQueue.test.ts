import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';

process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.FEATURE_EMAIL = 'true';
process.env.EMAIL_PROVIDER = 'mailpit';

type Row = {
	id: string;
	orderId: string;
	recipientEmail: string;
	eventType: string;
	status: string;
	attempts: number;
	lastAttemptAt: Date | null;
};

type Condition = Partial<Record<keyof Row, unknown>> & { OR?: Condition[] };

let row: Row;
let storedToken: string;

function matches(where: Condition): boolean {
	return Object.entries(where).every(([field, wanted]) => {
		if (field === 'OR') return (wanted as Condition[]).some(matches);
		const value = row[field as keyof Row];
		if (wanted instanceof Date) return value instanceof Date && +value === +wanted;
		if (wanted && typeof wanted === 'object' && 'lt' in wanted) {
			return value !== null && value < (wanted.lt as Date);
		}
		return value === wanted;
	});
}

mock.module('@/lib/prisma', () => ({
	prisma: {
		passportOrder: {
			findUnique: async () => ({
				id: 'order-1',
				recipientEmail: 'maker@example.com',
				recipientName: 'Maker',
				recipientToken: storedToken,
				ysws: null,
				org: null,
				shipments: []
			})
		},
		emailDelivery: {
			findMany: async ({ where }: { where: Condition }) => (matches(where) ? [{ ...row }] : []),
			updateMany: async ({ where, data }: { where: Condition; data: Partial<Row> }) => {
				if (!matches(where)) return { count: 0 };
				Object.assign(row, data);
				return { count: 1 };
			},
			update: async ({ data }: { data: { status: string } }) => {
				row.status = data.status;
				return row;
			}
		}
	}
}));

const realFetch = globalThis.fetch;
let sends: number;

const { encryptPII } = await import('@/lib/encryption');
const { processEmailQueue } = await import('@/lib/services/email.service');

beforeEach(async () => {
	sends = 0;
	storedToken = await encryptPII('token');
	row = {
		id: 'delivery-1',
		orderId: 'order-1',
		recipientEmail: 'maker@example.com',
		eventType: 'ORDER_CREATED',
		status: 'pending',
		attempts: 0,
		lastAttemptAt: null
	};
	globalThis.fetch = (async () => {
		sends++;
		await new Promise((resolve) => setTimeout(resolve, 20));
		return new Response('{}');
	}) as unknown as typeof fetch;
});

afterAll(() => {
	globalThis.fetch = realFetch;
});

describe('email queue', () => {
	it('sends a row once when two runs overlap', async () => {
		await Promise.all([processEmailQueue(), processEmailQueue()]);
		expect(sends).toBe(1);
		expect(row.status).toBe('sent');
	});

	it('leaves a row alone while another run is sending it', async () => {
		row.status = 'retrying';
		row.lastAttemptAt = new Date();
		await processEmailQueue();
		expect(sends).toBe(0);
	});

	it('picks up a row whose run died', async () => {
		row.status = 'retrying';
		row.lastAttemptAt = new Date(Date.now() - 60 * 60 * 1000);
		await processEmailQueue();
		expect(sends).toBe(1);
	});
});
