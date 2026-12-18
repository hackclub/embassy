import { describe, expect, it } from 'bun:test';
import { plausibleScriptUrl } from '@/lib/plausible';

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
