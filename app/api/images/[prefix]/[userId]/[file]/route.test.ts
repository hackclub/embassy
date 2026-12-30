import { expect, it, mock } from 'bun:test';

const rateLimit = mock(async () => ({ allowed: false }));
mock.module('@/lib/rate-limit', () => ({
	rateLimit,
	RATE_LIMITS: { images: {} },
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));
mock.module('@/lib/r2', () => ({ getR2Config: () => null, r2Client: () => null }));

const { GET } = await import('./route');

const params = Promise.resolve({
	prefix: 'shop',
	userId: 'user1',
	file: `${'a'.repeat(32)}.webp`
});
const open = (headers: Record<string, string>) =>
	GET(new Request('http://localhost/api/images/shop/user1/file', { headers }), { params });

it('limits visitors', async () => {
	expect((await open({ host: 'embassy.example' })).status).toBe(429);
});

it("does not limit the site's own image optimizer", async () => {
	expect((await open({ 'x-forwarded-for': '10.0.0.1' })).status).toBe(503);
});
