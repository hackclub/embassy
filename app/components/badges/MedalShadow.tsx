'use client';

import { useEffect, useRef, useState } from 'react';
import {
	preparePicture,
	type Picture
} from '@/app/(site)/start/practice/pixelLevels';
import { createResolver, type Resolver } from '@/app/(site)/start/practice/resolve';

const turningMs = 450;

export default function MedalShadow({ src, real }: { src: string; real: boolean }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const resolverRef = useRef<Resolver | null>(null);
	const timeRef = useRef(0);
	const [picture, setPicture] = useState<Picture | null>(null);

	useEffect(() => {
		const image = new Image();
		image.onload = () => {
			const part = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
			setPicture(preparePicture({ image, part, aspect: part.width / part.height }, 100, 1));
		};
		image.src = src;
		return () => {
			image.onload = null;
		};
	}, [src]);

	useEffect(() => {
		const context = canvasRef.current?.getContext('2d');
		if (!context || !picture) return;
		resolverRef.current = createResolver(context, picture);
		resolverRef.current.aim({ x: picture.columns / 2, y: picture.rows / 2 });
		resolverRef.current.draw(timeRef.current);
	}, [picture]);

	useEffect(() => {
		const goal = real ? 1 : 0;
		if (!picture || timeRef.current === goal) return;
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		let before: number | null = null;
		let frame = requestAnimationFrame(function step(now) {
			const passed = calm ? 1 : (now - (before ?? now - 16)) / turningMs;
			before = now;
			timeRef.current = real
				? Math.min(1, timeRef.current + passed)
				: Math.max(0, timeRef.current - passed);
			resolverRef.current?.draw(timeRef.current);
			if (timeRef.current !== goal) frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [picture, real]);

	return (
		<canvas
			ref={canvasRef}
			aria-hidden="true"
			width={50}
			height={100}
			className="h-25 w-12.5 [image-rendering:pixelated]"
		/>
	);
}
