import { describe, expect, it } from 'bun:test';
import { plausibleInit, plausibleScriptUrl } from '@/lib/plausible';

describe('plausibleScriptUrl', () => {
	it('is off when blank', () => {
		expect(plausibleScriptUrl('')).toBeUndefined();
	});

	it('accepts only https urls', () => {
		expect(plausibleScriptUrl('https://plausible.io/js/pa-example.js')).toBe(
			'https://plausible.io/js/pa-example.js'
		);
		expect(plausibleScriptUrl('http://plausible.io/js/pa-example.js')).toBeUndefined();
		expect(plausibleScriptUrl('not a url')).toBeUndefined();
	});
});

type Payload = Record<string, unknown>;

function initTransform(): (payload: Payload) => Payload {
	let transform: ((payload: Payload) => Payload) | undefined;
	const plausible = {
		init: (options: { transformRequest: (payload: Payload) => Payload }) => {
			transform = options.transformRequest;
		}
	};
	new Function('window', 'plausible', plausibleInit)({ plausible }, plausible);
	if (!transform) throw new Error('no transform');
	return transform;
}

describe('plausibleInit', () => {
	it('removes gift codes from the url, referrer and event props', () => {
		const sent = initTransform()({
			n: 'pageview',
			u: 'https://example.com/me/gift/ABCD-EFGH-JKMN?from=slack',
			r: 'https://example.com/auth?callbackUrl=%2Fme%2Fgift%2FABCD-EFGH-JKMN&x=1',
			p: { url: 'https://example.com/me/gift/abcd%20efgh%20jkmn' }
		});
		expect(sent).toEqual({
			n: 'pageview',
			u: 'https://example.com/me/gift/[REDACTED]?from=slack',
			r: 'https://example.com/auth?callbackUrl=%2Fme%2Fgift%2F[REDACTED]&x=1',
			p: { url: 'https://example.com/me/gift/[REDACTED]' }
		});
	});

	it('leaves other pages alone', () => {
		const payload = { u: 'https://example.com/me/gift', r: null };
		expect(initTransform()(payload)).toEqual(payload);
	});
});
