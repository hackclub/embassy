'use client';

import { useEffect, useRef } from 'react';
import { guestbookArt, placedAt, type GuestbookPlacement } from '@/lib/profile/guestbookArt';
import styles from './guestbook.module.css';
import { spotOf, StickerPicture } from './WallSticker';

const steps: Record<string, [number, number]> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -5],
	ArrowDown: [0, 5]
};

export default function DraftSticker({
	draft,
	onChange,
	onSave,
	onCancel
}: {
	draft: GuestbookPlacement;
	onChange: (next: GuestbookPlacement) => void;
	onSave: () => void;
	onCancel: () => void;
}) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const grabRef = useRef({ x: 0, y: 0 });

	useEffect(() => buttonRef.current?.focus({ preventScroll: true }), []);

	const drag = (event: React.PointerEvent<HTMLElement>) => {
		const wall = event.currentTarget.parentElement;
		if (!wall || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
		const box = wall.getBoundingClientRect();
		const { offsetWidth, offsetHeight } = event.currentTarget;
		onChange(
			placedAt(
				draft,
				((event.clientX - grabRef.current.x - box.left) / (box.width - offsetWidth)) * 100,
				((event.clientY - grabRef.current.y - box.top) / (box.height - offsetHeight)) * 100
			)
		);
	};

	return (
		<button
			ref={buttonRef}
			type="button"
			aria-label={`Your ${guestbookArt[draft.art].label.toLowerCase()}. Arrows move it, Enter saves, Escape cancels.`}
			style={spotOf(draft)}
			onPointerDown={(event) => {
				const box = event.currentTarget.getBoundingClientRect();
				grabRef.current = { x: event.clientX - box.left, y: event.clientY - box.top };
				event.currentTarget.setPointerCapture(event.pointerId);
			}}
			onPointerMove={drag}
			onKeyDown={(event) => {
				const step = steps[event.key];
				if (event.key === 'Enter') onSave();
				else if (event.key === 'Escape') onCancel();
				else if (!step) return;
				event.preventDefault();
				if (!step) return;
				const far = event.shiftKey ? 5 : 1;
				onChange(placedAt(draft, draft.x + step[0] * far, draft.y + step[1] * far));
			}}
			className={`${styles.spot} z-10 cursor-grab touch-none outline-2 outline-offset-2 outline-current outline-dashed active:cursor-grabbing`}
		>
			<StickerPicture art={draft.art} />
		</button>
	);
}
