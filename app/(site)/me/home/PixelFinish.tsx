'use client';

import { useEffect, useRef } from 'react';
import { onThemeChange } from '@/components/theme/ThemeToggle';
import styles from './homeCards.module.css';
import { onPixelClock } from './pixelClock';
import type { PixelField } from './pixelFields';
import { pixelPainter } from './pixelPainter';

// the moving pixels behind a card. goes straight into the card, so it can keep off the card's words
export default function PixelFinish({ field }: { field: PixelField }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		const card = canvas?.parentElement?.parentElement;
		if (!canvas || !card) return;
		const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		let stop = () => {};
		const start = () => {
			stop();
			const draw = pixelPainter(canvas, card, field);
			draw(performance.now() / 1000, null);
			if (!still) stop = onPixelClock(card, draw);
		};
		const resized = new ResizeObserver(start);
		resized.observe(card);
		const leave = onThemeChange(start);
		return () => {
			resized.disconnect();
			leave();
			stop();
		};
	}, [field]);

	return (
		<div
			aria-hidden="true"
			className={`${styles.pixels} pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-2xl`}
		>
			<canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
		</div>
	);
}
