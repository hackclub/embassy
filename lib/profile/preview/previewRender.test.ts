import { describe, expect, it, mock } from 'bun:test';
import sharp from 'sharp';
import type { PublicProfile } from '../publicProfile';

let avatarStatus = 200;
const avatarBytes = await sharp({
	create: { width: 8, height: 8, channels: 3, background: '#00ff00' }
})
	.png()
	.toBuffer();
mock.module('@/lib/profile/image', () => ({
	proxyAvatar: async () => new Response(new Uint8Array(avatarBytes), { status: avatarStatus }),
	proxyStoredImage: async () => new Response(new Uint8Array(avatarBytes), { status: avatarStatus })
}));

const { renderPreview } = await import('../../../app/u/[username]/preview/renderPreview');
const { projectPreview } = await import('./previewImages');
const { previewFont } = await import('./previewFont');
const { logo, nameLayout, previewSize } = await import('./previewLayout');

const profile = {
	username: 'pixel',
	accent: 'violet',
	banner: 'sunset',
	projects: []
} as unknown as PublicProfile;

const render = (avatarSource: string | null) =>
	renderPreview({ profile, avatarSource, userId: 'owner', version: 'one' });

// inside the round picture and clear of the initial
async function pixelAt(bytes: Uint8Array, left = 176, top = 90) {
	const spot = { left, top, width: 1, height: 1 };
	return [...(await sharp(bytes).extract(spot).removeAlpha().raw().toBuffer())];
}

describe('profile preview picture', () => {
	it('fits every name on one line, clear of the logo', async () => {
		const { lineWidth } = await previewFont();
		for (const name of ['zoe', 'quietbytes', 'jumpy-piggy-puppy', 'w'.repeat(20), 'm'.repeat(20)]) {
			const layout = nameLayout(lineWidth(name));
			expect(layout.size).toBeGreaterThanOrEqual(60);
			expect(layout.right).toBeLessThan(previewSize.width - 40);
			expect(layout.right < logo.left || layout.bottom < logo.top).toBe(true);
		}
	});

	it('draws the avatar, and a placeholder without one or when it fails', async () => {
		const realFetch = globalThis.fetch;
		const fetched = mock(() => {});
		// the renderer reads its own inlined wasm from a data address, nothing else may be fetched
		globalThis.fetch = (async (input: string, init?: RequestInit) => {
			if (!String(input).startsWith('data:')) fetched();
			return realFetch(input, init);
		}) as typeof fetch;
		try {
			const drawn = await render('https://avatars.test/one');
			const size = await sharp(drawn.bytes).metadata();
			expect([size.format, size.width, size.height]).toEqual(['png', 1200, 630]);
			expect(drawn.complete).toBe(true);
			expect(await pixelAt(drawn.bytes)).toEqual([0, 255, 0]);
			// round: the frame's corner shows the banner, not the white frame
			expect(await pixelAt(drawn.bytes, 80, 72)).not.toEqual([255, 255, 255]);
			expect(await pixelAt(drawn.bytes, 176, 62)).toEqual([255, 255, 255]);

			const bare = await render(null);
			expect(bare.complete).toBe(true);
			expect(await pixelAt(bare.bytes)).toEqual([0xc6, 0xb7, 0xee]);

			avatarStatus = 404;
			const failed = await render('https://avatars.test/one');
			expect(failed.complete).toBe(false);
			expect(await pixelAt(failed.bytes)).toEqual([0xc6, 0xb7, 0xee]);
			expect(fetched).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = realFetch;
		}
	});

	it('frames the project picture on the banner, or gives up without one', async () => {
		const drawing = {
			banner: 'sunset',
			ramp: ['#140f2e', '#2c1f5c', '#5b3f9e', '#a35cb4', '#f08aa0', '#ffd08a', '#fff1c9'],
			seedText: 'pixel',
			pictureKey: 'thumbnails/owner/one.webp'
		} as const;
		avatarStatus = 200;
		const drawn = (await projectPreview(drawing))!;
		const size = await sharp(drawn).metadata();
		expect([size.width, size.height]).toEqual([1200, 630]);
		expect(await pixelAt(drawn, 600, 315)).toEqual([0, 255, 0]);
		avatarStatus = 404;
		expect(await projectPreview(drawing)).toBeNull();
	});
});
