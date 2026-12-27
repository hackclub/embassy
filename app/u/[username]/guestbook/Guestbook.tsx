'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
	leaveStickerAction,
	removeStickerAction,
	takeStickerBackAction,
	type GuestbookState
} from '@/app/actions/guestbook';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import { actionErrorMessage } from '@/lib/actionError';
import type { GuestbookView } from '@/lib/profile/guestbook';
import {
	guestbookArt,
	openPlace,
	type GuestbookArtId,
	type GuestbookPlacement
} from '@/lib/profile/guestbookArt';
import { buttonClass } from '../surfaces';
import DraftSticker from './DraftSticker';
import GreySticker from './GreySticker';
import styles from './guestbook.module.css';
import PageLinks from './PageLinks';
import StickerTray from './StickerTray';
import WallSticker, { edgeClass, spotOf, StickerPicture } from './WallSticker';

const greySlots: { art: GuestbookArtId; x: number; y: number }[] = [
	{ art: 'passport', x: 2, y: 35 },
	{ art: 'shark', x: 18, y: 75 },
	{ art: 'stamp', x: 34, y: 20 },
	{ art: 'playdate', x: 50, y: 65 },
	{ art: 'invader', x: 66, y: 30 },
	{ art: 'medal', x: 82, y: 80 },
	{ art: 'tickets', x: 98, y: 40 }
];

export default function Guestbook({
	username,
	view,
	headingClass
}: {
	username: string;
	view: GuestbookView;
	headingClass: string;
}) {
	const { stickers, own, page, pages, viewer } = view;
	const [draft, setDraft] = useState<GuestbookPlacement | null>(null);
	const [removing, setRemoving] = useState(false);
	const [askedId, setAskedId] = useState<string | null>(null);
	const [error, setError] = useState('');
	const [pending, startTransition] = useTransition();
	const mainButtonRef = useRef<HTMLButtonElement>(null);
	const busyRef = useRef(false);

	// a button that was just pressed can be gone now, and focus with it
	useEffect(() => {
		if (busyRef.current && document.activeElement === document.body) {
			mainButtonRef.current?.focus({ preventScroll: true });
		}
		busyRef.current = draft !== null || removing;
	}, [draft, removing, stickers]);

	const shown = draft ?? own;
	const onWall = shown ? [...stickers, shown] : stickers;
	const greys =
		onWall.length < greySlots.length
			? greySlots.filter((slot) => onWall.every(({ x }) => Math.abs(x - slot.x) > 12))
			: [];
	const canRemove = stickers.some(({ id }) => id !== null);
	const start = (art: GuestbookArtId = 'passport', at = openPlace(stickers)) => {
		setError('');
		setRemoving(false);
		setDraft(own ?? { art, x: at.x, y: at.y });
	};
	const run = (work: () => Promise<GuestbookState>) =>
		startTransition(async () => {
			const result = await work().catch((failure) => ({ error: actionErrorMessage(failure) }));
			setError(result.error ?? '');
			if (!result.error) setDraft(null);
		});

	const save = () => {
		if (draft && !pending) run(() => leaveStickerAction(username, draft));
	};

	return (
		<section aria-label="Guestbook" className="flex flex-col gap-3">
			<div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
				<h2 className={headingClass}>Guestbook</h2>
				<div className="flex items-center gap-2 text-sm">
					<PageLinks username={username} page={page} pages={pages} />
					{canRemove ? (
						<button
							type="button"
							aria-pressed={removing}
							ref={mainButtonRef}
							onClick={() => {
								setDraft(null);
								setAskedId(null);
								setRemoving(!removing);
							}}
							className={buttonClass}
						>
							{removing ? 'Done' : 'Tidy up'}
						</button>
					) : null}
					{viewer === 'visitor' && !draft ? (
						<button
							ref={mainButtonRef}
							type="button"
							onClick={() => start()}
							className={buttonClass}
						>
							{own ? 'Move yours' : 'Leave a sticker'}
						</button>
					) : null}
					{viewer === 'signedOut' ? (
						<Link
							href={`/auth/signin?callbackUrl=/u/${username}`}
							prefetch={false}
							rel="nofollow"
							className={buttonClass}
						>
							Leave a sticker
						</Link>
					) : null}
				</div>
			</div>
			{draft ? (
				<div className="flex flex-wrap items-center justify-between gap-3">
					<StickerTray chosen={draft.art} onChoose={(art) => setDraft({ ...draft, art })} />
					<div className="flex items-center gap-2">
						<button
							type="button"
							disabled={pending}
							onClick={save}
							className={buttonClass}
						>
							Save
						</button>
						{own ? (
							<button
								type="button"
								disabled={pending}
								onClick={() => run(() => takeStickerBackAction(username))}
								className={buttonClass}
							>
								Take it back
							</button>
						) : null}
						<button
							type="button"
							disabled={pending}
							onClick={() => setDraft(null)}
							className={buttonClass}
						>
							Cancel
						</button>
					</div>
					<p className="w-full text-sm text-govuk-text-muted">
						Drag it where you like. Your username shows on it if your page is public.
					</p>
				</div>
			) : null}
			<p role="alert" className="text-sm text-[#a12622] empty:hidden dark:text-red-400">
				{error}
			</p>
			<div className={`${styles.wall} ${onWall.length === 0 ? styles.bare : ''}`}>
				{greys.map((slot) => (
					<GreySticker
						key={slot.art}
						art={slot.art}
						style={spotOf(slot)}
						className={greySlots.indexOf(slot) % 2 ? styles.extra! : ''}
						onPick={
							viewer === 'visitor' && !own && !draft ? () => start(slot.art, slot) : undefined
						}
					/>
				))}
				{/* the newest comes first and is drawn on top */}
				{stickers.toReversed().map((sticker, index) => (
					<WallSticker
						key={sticker.id ?? index}
						sticker={sticker}
						removing={removing}
						asked={sticker.id !== null && sticker.id === askedId}
						onAsk={setAskedId}
						disabled={pending}
						onRemove={(stickerId) => run(() => removeStickerAction(stickerId))}
					/>
				))}
				{draft ? (
					<DraftSticker
						draft={draft}
						onChange={setDraft}
						onSave={save}
						onCancel={() => setDraft(null)}
					/>
				) : own ? (
					<button
						type="button"
						style={spotOf(own)}
						aria-label={`Your ${guestbookArt[own.art].label.toLowerCase()}. Move it.`}
						onClick={() => start()}
						className={`${styles.spot} ${edgeClass(own.x)} cursor-pointer ${slickFocusClass}`}
					>
						<StickerPicture art={own.art} />
						<span aria-hidden="true" className={styles.name}>
							you
						</span>
					</button>
				) : null}
			</div>
			{onWall.length === 0 ? (
				<p className="-mt-5 text-sm text-govuk-text-muted">No stickers yet</p>
			) : null}
		</section>
	);
}
