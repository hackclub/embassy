import { z } from 'zod';

// the whole choice: only our own art, so nothing rude can be left
export const guestbookArt = {
	passport: { label: 'Passport', src: '/embassy-passport.png' },
	stamp: { label: 'Stamp', src: '/start/stamp.webp' },
	tickets: { label: 'Boarding pass', src: '/stuff/boarding_pass.png' },
	snowflake: { label: 'Snowflake', src: '/badges/freeze.png' },
	medal: { label: 'Medal', src: '/badges/consul.png' },
	invader: { label: 'Invader', src: '/ttyBanner/invader.png' },
	shark: { label: 'Shark', src: '/stuff/HAJ.webp' },
	playdate: { label: 'Playdate', src: '/ttyBanner/playdate.png' },
	hackpad: { label: 'Hackpad', src: '/start/hackpad.webp' },
	laptop: { label: 'Laptop', src: '/start/laptopGame.webp' },
	badge: { label: 'Bat badge', src: '/start/cutBlinky.webp' },
	printer: { label: 'Printer', src: '/ttyBanner/bambuA1Mini.png' }
} as const;

export type GuestbookArtId = keyof typeof guestbookArt;

export const guestbookArtIds = Object.keys(guestbookArt) as GuestbookArtId[];

export function isGuestbookArt(value: unknown): value is GuestbookArtId {
	return typeof value === 'string' && Object.hasOwn(guestbookArt, value);
}

export type GuestbookPlacement = { art: GuestbookArtId; x: number; y: number };

const percent = z
	.number()
	.min(0)
	.max(100)
	.transform((value) => Math.round(value * 100) / 100);

const placementSchema = z.object({
	art: z.custom<GuestbookArtId>(isGuestbookArt),
	x: percent,
	y: percent
});

export function checkPlacement(input: unknown): GuestbookPlacement | null {
	const parsed = placementSchema.safeParse(input);
	return parsed.success ? parsed.data : null;
}

const inside = (value: number) => Math.min(100, Math.max(0, Math.round(value * 100) / 100));

export function placedAt(sticker: GuestbookPlacement, x: number, y: number): GuestbookPlacement {
	return { ...sticker, x: inside(x), y: inside(y) };
}

type Place = { x: number; y: number };

const places: Place[] = [30, 70, 0, 100].flatMap((y) =>
	Array.from({ length: 13 }, (_, step) => ({ x: 2 + step * 8, y }))
);

// the wall is wide, so sideways counts for more
export function openPlace(taken: readonly Place[]): Place {
	if (taken.length === 0) return { x: 50, y: 30 };
	const room = (place: Place) =>
		Math.min(...taken.map(({ x, y }) => Math.hypot(x - place.x, (y - place.y) / 5)));
	return places.reduce((best, place) => (room(place) > room(best) ? place : best));
}
