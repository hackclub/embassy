import { prisma } from '../prisma';
import { isGuestbookArt, type GuestbookPlacement } from './guestbookArt';
import { publicHandles } from './publicHandles';

export const guestbookPageSize = 18;

export type GuestbookSticker = GuestbookPlacement & {
	from: string | null;
	id: string | null;
};

export type GuestbookViewer = 'signedOut' | 'visitor' | 'owner' | 'refused';

export type GuestbookView = {
	stickers: GuestbookSticker[];
	own: GuestbookPlacement | null;
	page: number;
	pages: number;
	viewer: GuestbookViewer;
};

export async function guestbookOn(profileUserId: string): Promise<boolean> {
	const profile = await prisma.makerProfile.findUnique({
		where: { userId: profileUserId },
		select: { guestbookEnabled: true }
	});
	return profile?.guestbookEnabled ?? false;
}

const drawn = { art: true, x: true, y: true } as const;

function placement({ art, x, y }: { art: string; x: number; y: number }) {
	return isGuestbookArt(art) ? { art, x, y } : null;
}

export async function loadGuestbook(
	profileUserId: string,
	viewer: { id: string; isAdmin: boolean } | null,
	wantedPage: number
): Promise<GuestbookView> {
	const isOwner = viewer?.id === profileUserId;
	const others = {
		profileUserId,
		removedAt: null,
		...(viewer ? { visitorId: { not: viewer.id } } : {})
	};
	const [count, mine] = await Promise.all([
		prisma.guestbookSticker.count({ where: others }),
		viewer && !isOwner
			? prisma.guestbookSticker.findUnique({
					where: { profileUserId_visitorId: { profileUserId, visitorId: viewer.id } },
					select: { ...drawn, removedAt: true }
				})
			: null
	]);
	const pages = Math.max(1, Math.ceil(count / guestbookPageSize));
	const page = Math.min(pages, Math.max(1, Math.trunc(wantedPage) || 1));
	const rows = await prisma.guestbookSticker.findMany({
		where: others,
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
		skip: (page - 1) * guestbookPageSize,
		take: guestbookPageSize,
		select: { ...drawn, id: true, visitorId: true }
	});
	const handles = await publicHandles(rows.map((row) => row.visitorId));
	const mayRemove = isOwner || Boolean(viewer?.isAdmin);
	return {
		stickers: rows.flatMap((row) => {
			const place = placement(row);
			if (!place) return [];
			return [
				{ ...place, from: handles.get(row.visitorId) ?? null, id: mayRemove ? row.id : null }
			];
		}),
		own: mine && !mine.removedAt ? placement(mine) : null,
		page,
		pages,
		viewer: !viewer
			? 'signedOut'
			: isOwner
				? 'owner'
				: mine?.removedAt
					? 'refused'
					: 'visitor'
	};
}
