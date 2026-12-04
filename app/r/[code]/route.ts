import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { getBaseUrl } from '@/lib/base-url';
import {
	findReferrerByCode,
	normalizeReferralCode,
	referralCookieMaxAgeSeconds,
	referralCookieName
} from '@/lib/referrals';

export const dynamic = 'force-dynamic';

export async function GET(
	_request: NextRequest,
	{ params }: { params: Promise<{ code: string }> }
) {
	const { code: rawCode } = await params;
	const baseUrl = getBaseUrl();

	if ((await auth())?.user) {
		return NextResponse.redirect(new URL('/me', baseUrl));
	}

	const code = normalizeReferralCode(rawCode);
	const referrer = code ? await findReferrerByCode(code) : null;
	if (!code || !referrer) return NextResponse.redirect(new URL('/', baseUrl));

	const response = NextResponse.redirect(new URL('/invite', baseUrl));
	response.cookies.set(referralCookieName, code, {
		httpOnly: true,
		sameSite: 'lax',
		secure: baseUrl.startsWith('https://'),
		maxAge: referralCookieMaxAgeSeconds,
		path: '/'
	});
	return response;
}
