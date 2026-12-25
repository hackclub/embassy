import { NextResponse } from 'next/server';
import { getBaseUrl } from '@/lib/base-url';
import { clientIpFrom } from '@/lib/client-ip';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';
import { ensureReferralCode } from '@/lib/referrals';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ username: string }> }) {
	const baseUrl = getBaseUrl();
	// one answer for unknown, private, banned and limited, so none of them can be told apart
	const home = () => NextResponse.redirect(new URL('/', baseUrl));
	const ip = clientIpFrom(request.headers.get('x-forwarded-for'));
	// the same quota as the page
	const limit = await rateLimitIdentifier(`${ip}:ip`, RATE_LIMITS.publicPage);
	if (!limit.allowed) return home();
	const maker = await findVisibleMaker((await params).username);
	if (!maker || maker.isPrivate) return home();
	const code = await ensureReferralCode(maker.userId);
	return NextResponse.redirect(new URL(`/r/${code}`, baseUrl));
}
