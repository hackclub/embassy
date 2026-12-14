import { describe, expect, it, mock, type Mock } from 'bun:test';
import {
	parseStampGrant,
	stampGrantReply,
	superadminOnlyStampReply,
	type StampGrantDeps
} from '@/lib/slackStampGrant';

const mentions = ['UTARGET'];

function deps(
	overrides: Partial<StampGrantDeps> = {}
): StampGrantDeps & { grant: Mock<StampGrantDeps['grant']> } {
	return {
		findSender: mock(async (slackId: string) =>
			slackId === 'UBOSS' ? { id: 'boss', role: 'SUPERADMIN' } : { id: 'plain', role: 'ADMIN' }
		),
		findBySlackId: mock(async (slackId: string) =>
			slackId === 'UTARGET' ? { id: 'target' } : null
		),
		findByEmail: mock(async (email: string) =>
			email === 'kid@example.com' ? { id: 'kid', slackId: null } : null
		),
		grant: mock<StampGrantDeps['grant']>(async () => ({
			ok: true,
			duplicate: false,
			balance: 8
		})),
		...overrides
	} as StampGrantDeps & { grant: Mock<StampGrantDeps['grant']> };
}

const base = { senderSlackId: 'UBOSS', channel: 'C1', ts: '1.2' };

describe('parseStampGrant', () => {
	it('reads digits, words and a tag', () => {
		expect(parseStampGrant({ text: 'give <@UTARGET> 3 stamps', mentions })).toEqual({
			amount: { kind: 'ok', count: 3 },
			target: { kind: 'slack', slackId: 'UTARGET' }
		});
		expect(parseStampGrant({ text: 'Award <@UTARGET> a stamp', mentions })?.amount).toEqual({
			kind: 'ok',
			count: 1
		});
		expect(
			parseStampGrant({ text: 'gift <@UTARGET> twenty five stamps', mentions })?.amount
		).toEqual({
			kind: 'ok',
			count: 25
		});
		expect(parseStampGrant({ text: 'send <@UTARGET> fifty stamps', mentions })?.amount).toEqual({
			kind: 'ok',
			count: 50
		});
	});

	it('reads me, myself and emails', () => {
		expect(parseStampGrant({ text: 'give me 1 stamp' })?.target).toEqual({
			kind: 'self'
		});
		expect(parseStampGrant({ text: 'grant myself two stamps' })?.target).toEqual({ kind: 'self' });
		expect(parseStampGrant({ text: 'give Kid@Example.com 2 stamps' })?.target).toEqual({
			kind: 'email',
			email: 'kid@example.com'
		});
		expect(
			parseStampGrant({
				text: 'give <mailto:kid@example.com|kid@example.com> 2 stamps'
			})?.target
		).toEqual({ kind: 'email', email: 'kid@example.com' });
	});

	it('flags bad counts', () => {
		const reason = (text: string) => {
			const amount = parseStampGrant({ text, mentions })?.amount;
			return amount?.kind === 'invalid' ? amount.reason : amount;
		};
		expect(reason('give <@UTARGET> -5 stamps')).toBe('negative');
		expect(reason('give <@UTARGET> 1.5 stamps')).toBe('decimal');
		expect(reason('give <@UTARGET> 0 stamps')).toBe('zero');
		expect(reason('give <@UTARGET> 51 stamps')).toBe('tooMany');
		expect(reason('give <@UTARGET> stamps')).toBe('missing');
	});

	it('treats none, several or mixed targets as unclear', () => {
		expect(parseStampGrant({ text: 'give 3 stamps' })?.target).toEqual({
			kind: 'unclear'
		});
		expect(
			parseStampGrant({
				text: 'give <@UA> <@UB> 3 stamps',
				mentions: ['UA', 'UB']
			})?.target
		).toEqual({ kind: 'unclear' });
		expect(
			parseStampGrant({ text: 'give me and <@UA> 3 stamps', mentions: ['UA'] })?.target
		).toEqual({
			kind: 'unclear'
		});
	});

	it('ignores other text', () => {
		expect(
			parseStampGrant({
				text: 'how many stamps does <@UTARGET> have?',
				mentions
			})
		).toBeNull();
		expect(parseStampGrant({ text: 'give <@UTARGET> a cookie', mentions })).toBeNull();
	});
});

describe('stampGrantReply', () => {
	const request = (text: string, extra: string[] = mentions) => {
		const parsed = parseStampGrant({ text, mentions: extra });
		if (!parsed) throw new Error('not a grant');
		return { ...base, ...parsed };
	};

	it('refuses non superadmins without touching the ledger', async () => {
		const d = deps();
		const reply = await stampGrantReply(
			{ ...request('give <@UTARGET> 3 stamps'), senderSlackId: 'UOTHER' },
			d
		);
		expect(reply).toBe(superadminOnlyStampReply);
		expect(reply).not.toMatch(/read-only/i);
		expect(d.grant).not.toHaveBeenCalled();
	});

	it('fails closed when the sender lookup throws', async () => {
		const d = deps({
			findSender: async () => {
				throw new Error('down');
			}
		});
		expect(await stampGrantReply(request('give <@UTARGET> 3 stamps'), d)).toBe(
			superadminOnlyStampReply
		);
	});

	it('grants to a tagged user and reports the balance', async () => {
		const d = deps();
		expect(await stampGrantReply(request('give <@UTARGET> 3 stamps'), d)).toBe(
			'Gave <@UTARGET> 3 stamps. <@UTARGET> now has 8 stamps.'
		);
		expect(d.grant).toHaveBeenCalledWith({
			userId: 'target',
			amount: 3,
			messageKey: 'C1:1.2',
			grantedByUserId: 'boss',
			grantedBySlackId: 'UBOSS'
		});
	});

	it('grants to the sender for me', async () => {
		const d = deps();
		const reply = await stampGrantReply(request('give me 1 stamp', []), d);
		expect(reply).toContain('Gave <@UBOSS> 1 stamp.');
		expect(d.grant.mock.calls[0]?.[0].userId).toBe('boss');
	});

	it('looks up by email without echoing it', async () => {
		const d = deps();
		const reply = await stampGrantReply(request('give kid@example.com 2 stamps', []), d);
		expect(d.grant.mock.calls[0]?.[0].userId).toBe('kid');
		expect(reply).toBe('Gave that person 2 stamps. They now have 8 stamps.');
		expect(reply).not.toContain('@example');
		const missing = await stampGrantReply(request('give nobody@example.com 2 stamps', []), d);
		expect(missing).not.toContain('nobody');
	});

	it('does not grant for bad counts or unclear targets', async () => {
		const d = deps();
		for (const text of ['give <@UTARGET> -2 stamps', 'give <@UTARGET> 99 stamps']) {
			await stampGrantReply(request(text), d);
		}
		await stampGrantReply(request('give 3 stamps', []), d);
		expect(d.grant).not.toHaveBeenCalled();
	});

	it('reports a replay as already handled', async () => {
		const d = deps({
			grant: mock(async () => ({
				ok: true as const,
				duplicate: true,
				balance: 8
			}))
		});
		expect(await stampGrantReply(request('give <@UTARGET> 3 stamps'), d)).toBe(
			'That request was already handled. <@UTARGET> now has 8 stamps.'
		);
	});

	it('passes a refused grant through', async () => {
		const d = deps({
			grant: mock<StampGrantDeps['grant']>(async () => ({ ok: false, error: 'banned reply' }))
		});
		expect(await stampGrantReply(request('give <@UTARGET> 3 stamps'), d)).toBe('banned reply');
	});
});
