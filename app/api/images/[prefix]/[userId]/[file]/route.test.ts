import { expect, it, mock } from 'bun:test';

const limits = { images: { maxRequests: 1 }, optimizedImages: { maxRequests: 2 } };
const rateLimit = mock(async (_request: Request, _limit: { maxRequests: number }) => ({
	allowed: false
}));
mock.module('@/lib/rate-limit', () => ({
	rateLimit,
	RATE_LIMITS: limits,
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));
mock.module('@/lib/r2', () => ({ getR2Config: () => null, r2Client: () => null }));

const { GET } = await import('./route');

const params = Promise.resolve({ prefix: 'shop', userId: 'user1', file: 'picture.webp' });
const open = (headers: Record<string, string>) =>
	GET(new Request('http://localhost/api/images/shop/user1/file', { headers }), { params });

it('limits each visitor', async () => {
	expect((await open({ host: 'embassy.example' })).status).toBe(429);
	expect(rateLimit.mock.lastCall?.[1]).toBe(limits.images);
});

it("gives the site's own image optimizer a separate limit", async () => {
	expect((await open({ 'x-forwarded-for': '10.0.0.1' })).status).toBe(429);
	expect(rateLimit.mock.lastCall?.[1]).toBe(limits.optimizedImages);
});
