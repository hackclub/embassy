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
	proxyAvatar: async () => new Response(new Uint8Array(avatarBytes), { status: avatarStatus })
}));

const { renderPreview } = await import('../../../app/u/[username]/preview/renderPreview');
const { previewFont } = await import('./previewFont');
const { logo, nameLayout, previewSize, shipLine } = await import('./previewLayout');

const profile = {
	username: 'pixel',
	accent: 'violet',
	banner: 'sunset',
	projects: []
} as unknown as PublicProfile;

const render = (avatarSource: string | null) =>
	renderPreview({ profile, avatarSource, userId: 'owner', version: 'one' });

async function avatarCentre(bytes: Uint8Array) {
	const spot = { left: 100, top: 100, width: 1, height: 1 };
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

	it('names the ships, and says nothing without any', () => {
		expect([0, 1, 3].map(shipLine)).toEqual([null, '1 ship', '3 ships']);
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
			expect(await avatarCentre(drawn.bytes)).toEqual([0, 255, 0]);

			const bare = await render(null);
			expect(bare.complete).toBe(true);
			expect(await avatarCentre(bare.bytes)).toEqual([0xc6, 0xb7, 0xee]);

			avatarStatus = 404;
			const failed = await render('https://avatars.test/one');
			expect(failed.complete).toBe(false);
			expect(await avatarCentre(failed.bytes)).toEqual([0xc6, 0xb7, 0xee]);
			expect(fetched).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = realFetch;
		}
	});
});
