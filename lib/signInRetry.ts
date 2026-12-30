import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/safe-next';

const retryCookie = 'embassySignInRetry';
const retrySeconds = 120;
const callbackCookies = ['__Secure-authjs.callback-url', 'authjs.callback-url'];

function brokenSignIn(req: NextRequest, res: Response): boolean {
	if (!req.nextUrl.pathname.startsWith('/api/auth/callback/')) return false;
	const location = res.headers.get('location');
	if (!location) return false;
	const target = new URL(location, req.nextUrl.origin);
	return (
		target.pathname === '/api/auth/error' && target.searchParams.get('error') === 'Configuration'
	);
}

function wantedPage(req: NextRequest, origin: string): string {
	const saved = callbackCookies.map((name) => req.cookies.get(name)?.value).find(Boolean);
	return safeNext(saved, '/me', { allowWelcome: true, origin });
}

// an old tab or another browser finishes sign-in without its cookies, so start again once
export function retryBrokenSignIn(req: NextRequest, res: Response): Response {
	if (!brokenSignIn(req, res)) return res;
	const origin = new URL(res.headers.get('location') ?? '', req.nextUrl.origin).origin;
	const target = new URL('/auth/signin', origin);
	if (req.cookies.has(retryCookie)) {
		target.searchParams.set('error', 'Configuration');
		return NextResponse.redirect(target);
	}
	target.searchParams.set('callbackUrl', wantedPage(req, origin));
	const retry = NextResponse.redirect(target);
	retry.cookies.set(retryCookie, '1', {
		httpOnly: true,
		maxAge: retrySeconds,
		path: '/api/auth',
		sameSite: 'lax',
		secure: target.protocol === 'https:'
	});
	return retry;
}
