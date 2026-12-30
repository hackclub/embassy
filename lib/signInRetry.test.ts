import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import { retryBrokenSignIn } from './signInRetry';

const site = 'https://embassy.example';
const callback = '/api/auth/callback/hackclub?code=x&state=y';

function request(cookie = '', path = callback): NextRequest {
	return new NextRequest(`${site}${path}`, { headers: cookie ? { cookie } : {} });
}

function redirect(location: string): Response {
	return new Response(null, { status: 302, headers: { location } });
}

const broken = () => redirect(`${site}/api/auth/error?error=Configuration`);
const savedPage = (page: string) =>
	`__Secure-authjs.callback-url=${encodeURIComponent(`${site}${page}`)}`;

function target(res: Response): URL {
	return new URL(res.headers.get('location') ?? '');
}

describe('retryBrokenSignIn', () => {
	it('starts sign-in again and keeps the page the person wanted', () => {
		const res = retryBrokenSignIn(request(savedPage('/me/projects?ship=1')), broken());
		expect(target(res).pathname).toBe('/auth/signin');
		expect(target(res).searchParams.get('callbackUrl')).toBe('/me/projects?ship=1');
		expect(target(res).searchParams.has('error')).toBe(false);
		expect(res.headers.get('set-cookie')).toContain('embassySignInRetry=1');
	});

	it('stops after one retry', () => {
		const res = retryBrokenSignIn(request('embassySignInRetry=1'), broken());
		expect(target(res).searchParams.get('error')).toBe('Configuration');
		expect(res.headers.get('set-cookie')).toBeNull();
	});

	it('never sends the person to another site', () => {
		const cookie = `authjs.callback-url=${encodeURIComponent('https://evil.example/x')}`;
		const res = retryBrokenSignIn(request(cookie), broken());
		expect(target(res).origin).toBe(site);
		expect(target(res).searchParams.get('callbackUrl')).toBe('/me');
	});

	it('leaves a working sign-in and a cancelled one alone', () => {
		const worked = redirect(`${site}/me`);
		const cancelled = redirect(`${site}/auth/signin?error=OAuthCallbackError`);
		expect(retryBrokenSignIn(request(), worked)).toBe(worked);
		expect(retryBrokenSignIn(request(), cancelled)).toBe(cancelled);
	});

	it('only touches the sign-in callback', () => {
		const other = broken();
		expect(retryBrokenSignIn(request('', '/api/auth/session'), other)).toBe(other);
	});
});
