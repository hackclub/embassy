import { fetchWithTimeout } from '@/lib/http';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { airtableRequest } from '@/lib/unified';

const syncLog = createLogger({ component: 'signup-sync' });
const intervalMs = 5 * 60 * 1000;
// just under the interval, so the next tick on either replica can take it
const lockSeconds = 4 * 60;
// keeps the first run, which sends everyone, shorter than the lock
const maxPerRun = 500;
const airtableBatch = 10;
const emailField = 'Email';
const signUpField = 'Loops - embassySignUpAt';

type Signup = { email: string; createdAt: Date };

export function isSignupSyncOn(): boolean {
	return Boolean(
		process.env.SIGNUPS_TABLE_ID &&
			process.env.UNIFIED_AIRTABLE_API_KEY &&
			process.env.UNIFIED_AIRTABLE_BASE_ID
	);
}

async function listSyncedEmails(tableId: string): Promise<Set<string>> {
	const emails = new Set<string>();
	let offset: string | undefined;
	do {
		const params = new URLSearchParams({ pageSize: '100' });
		params.append('fields[]', emailField);
		if (offset) params.set('offset', offset);
		const response = await fetchWithTimeout(
			`https://api.airtable.com/v0/${encodeURIComponent(process.env.UNIFIED_AIRTABLE_BASE_ID!)}/${encodeURIComponent(tableId)}?${params}`,
			{
				headers: { Authorization: `Bearer ${process.env.UNIFIED_AIRTABLE_API_KEY}` },
				cache: 'no-store'
			}
		);
		if (!response.ok) throw new Error(`Airtable ${response.status}: ${response.statusText}`);
		const page = (await response.json()) as {
			records: Array<{ fields: Record<string, unknown> }>;
			offset?: string;
		};
		for (const record of page.records) {
			const email = record.fields[emailField];
			if (typeof email === 'string') emails.add(email.trim().toLowerCase());
		}
		offset = page.offset;
	} while (offset);
	return emails;
}

export async function syncSignups(): Promise<number> {
	const tableId = process.env.SIGNUPS_TABLE_ID;
	if (!tableId || !isSignupSyncOn()) return 0;
	const locked = await redis.set('signupSync:lock', '1', 'EX', lockSeconds, 'NX');
	if (locked !== 'OK') return 0;

	const users = await prisma.user.findMany({
		where: { email: { not: null }, bannedAt: null },
		select: { email: true, createdAt: true },
		orderBy: { createdAt: 'asc' }
	});
	const seen = await listSyncedEmails(tableId);
	const missing: Signup[] = [];
	for (const user of users) {
		const email = user.email?.trim().toLowerCase();
		if (!email || seen.has(email)) continue;
		seen.add(email);
		missing.push({ email, createdAt: user.createdAt });
	}

	const batch = missing.slice(0, maxPerRun);
	for (let start = 0; start < batch.length; start += airtableBatch) {
		await airtableRequest('PATCH', tableId, {
			performUpsert: { fieldsToMergeOn: [emailField] },
			records: batch.slice(start, start + airtableBatch).map((signup) => ({
				fields: { [emailField]: signup.email, [signUpField]: signup.createdAt.toISOString() }
			}))
		});
	}
	if (batch.length > 0) {
		syncLog.info({ sent: batch.length, left: missing.length - batch.length }, 'signups_synced');
	}
	return batch.length;
}

export function startSignupSync(): void {
	if (!isSignupSyncOn()) return;
	const run = () =>
		syncSignups().catch((error: unknown) => {
			syncLog.error(
				{ err: error instanceof Error ? error.message : String(error) },
				'signup_sync_failed'
			);
		});
	// redis is still connecting at boot, so the first run waits a little
	setTimeout(run, 10_000).unref();
	setInterval(run, intervalMs).unref();
}
