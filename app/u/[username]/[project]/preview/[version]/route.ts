import { accentRamps } from '@/app/u/[username]/accentStyles';
import { notFoundImage } from '@/lib/profile/image';
import { createRenderCache, PreviewBusyError } from '@/lib/profile/preview/previewCache';
import { projectPreview } from '@/lib/profile/preview/previewImages';
import { findPublicProject } from '@/lib/profile/publicProject';
import { createRateLimitResponse, rateLimit, RATE_LIMITS } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const cached = createRenderCache();

class PictureMissingError extends Error {}

type Params = { params: Promise<{ username: string; project: string }> };

export async function GET(request: Request, { params }: Params) {
	const quota = await rateLimit(request, RATE_LIMITS.profilePreviews);
	if (!quota.allowed) return createRateLimitResponse(quota);
	const { username, project } = await params;
	// asked every time, before anything kept is looked at
	const found = await findPublicProject(username, project, false);
	if (!found?.pictureKey || found.page.isPrivate) return notFoundImage();
	const { pictureKey, accent, banner, page } = found;
	try {
		const bytes = await cached(`${pictureKey} ${page.username} ${accent} ${banner}`, async () => {
			const picture = await projectPreview({
				banner,
				ramp: accentRamps[accent],
				seedText: page.username,
				pictureKey
			});
			if (!picture) throw new PictureMissingError();
			return { bytes: new Uint8Array(picture), complete: true };
		});
		return new Response(bytes, {
			headers: {
				'Content-Type': 'image/png',
				'Cache-Control': 'public, max-age=300',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	} catch (error) {
		if (error instanceof PictureMissingError) return notFoundImage();
		if (!(error instanceof PreviewBusyError)) throw error;
		return new Response('Busy', {
			status: 503,
			headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' }
		});
	}
}
