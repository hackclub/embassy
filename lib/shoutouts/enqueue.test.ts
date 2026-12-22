import { describe, expect, test } from 'bun:test';
import type { Prisma } from '@/generated/prisma/client';
import { enqueueShipShoutout } from './enqueue';

type Call = { name: string; input: Record<string, unknown> };

function fakeTransaction(earlier: number, shippedProjects: number) {
	const calls: Call[] = [];
	const record = (name: string, result: unknown) => async (input: Record<string, unknown>) => {
		calls.push({ name, input });
		return result;
	};
	const tx = {
		submission: {
			count: record('count', earlier),
			findMany: record(
				'findMany',
				Array.from({ length: shippedProjects }, (_, index) => ({ projectId: `p${index}` }))
			)
		},
		slackShoutout: {
			createMany: record('createMany', { count: 1 }),
			updateMany: record('updateMany', { count: 0 })
		}
	} as unknown as Prisma.TransactionClient;
	return { tx, calls };
}

const created = [
	{ id: 'sub1', projectId: 'p1' },
	{ id: 'sub2', projectId: 'p1' }
];

describe('enqueueShipShoutout', () => {
	test('queues one row for a new project, team or not', async () => {
		const { tx, calls } = fakeTransaction(0, 5);
		await enqueueShipShoutout(tx, 'user1', created);
		expect(calls.find((call) => call.name === 'createMany')?.input).toEqual({
			data: [
				{
					kind: 'SHIP',
					dedupeKey: 'ship:p1',
					userId: 'user1',
					projectId: 'p1',
					submissionId: 'sub1',
					shipNumber: 5
				}
			],
			skipDuplicates: true
		});
		expect(calls[0]?.input).toEqual({
			where: { projectId: 'p1', id: { notIn: ['sub1', 'sub2'] } }
		});
	});

	test('never creates a row for a project shipped before, only repoints an unposted row', async () => {
		const { tx, calls } = fakeTransaction(1, 1);
		await enqueueShipShoutout(tx, 'user1', created);
		expect(calls.map((call) => call.name)).toEqual(['count', 'updateMany']);
		expect(calls[1]?.input.where).toEqual({
			dedupeKey: 'ship:p1',
			status: { in: ['QUEUED', 'SKIPPED'] },
			sentAt: null
		});
		expect(calls[1]?.input.data).toMatchObject({ submissionId: 'sub1', attempts: 0 });
	});
});
