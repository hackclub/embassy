import { notFoundImage } from '@/lib/profile/image';
import { createRenderCache, PreviewBusyError } from '@/lib/profile/preview/previewCache';
import { loadPreview } from '@/lib/profile/preview/previewData';
import { createRateLimitResponse, rateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { renderPreview } from '../renderPreview';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const cached = createRenderCache();

export async function GET(request: Request, { params }: { params: Promise<{ username: string }> }) {
	const quota = await rateLimit(request, RATE_LIMITS.profilePreviews);
	if (!quota.allowed) return createRateLimitResponse(quota);
	// asked every time, before anything kept is looked at
	const source = await loadPreview((await params).username);
	if (!source) return notFoundImage();
	// an address with an older version gets the current picture, never an old one
	const key = `${source.userId} ${source.version} ${source.avatarSource}`;
	try {
		const bytes = await cached(key, () => renderPreview(source));
		return new Response(bytes, {
			headers: {
				'Content-Type': 'image/png',
				'Cache-Control': 'public, max-age=300',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch (error) {
		if (!(error instanceof PreviewBusyError)) throw error;
		return new Response('Busy', {
			status: 503,
			headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' }
		});
	}
}
