import { expect, test } from 'bun:test';
import { readOnceKey } from './onceKey';

test('accepts only a uuid, so anything else buys without a key', () => {
	expect(readOnceKey('0F8B7D0E-3C1A-4A52-9C0D-2A4F1C9B7E11')).toBe(
		'0f8b7d0e-3c1a-4a52-9c0d-2a4f1c9b7e11'
	);
	for (const value of [null, '', 'abc', 'x'.repeat(5000)]) expect(readOnceKey(value)).toBeNull();
});
