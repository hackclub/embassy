const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// a tab opened before the deploy sends none
export function readOnceKey(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const key = value.toLowerCase();
	return pattern.test(key) ? key : null;
}
