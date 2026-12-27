'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { cutOut, preparePicture, type Cutout, type Picture } from './pixelLevels';
import { createResolver, type Resolver, type Spot } from './resolve';

// one block size for every picture, so a small one just has fewer blocks
const block = 4;
const arriving = 550;
const leaving = 400;

function spotOn(
	canvas: HTMLCanvasElement,
	{ columns, rows }: Picture,
	pointer?: Spot | null
): Spot {
	if (!pointer) return { x: columns / 2, y: rows / 2 };
	const frame = canvas.getBoundingClientRect();
	return {
		x: columns / 2 + (pointer.x - frame.left - frame.width / 2) / block,
		y: rows / 2 + (pointer.y - frame.top - frame.height / 2) / block
	};
}

type Size = { width: number; height: number; scale: number };

function sizeOf(entry: ResizeObserverEntry): Size {
	const scale = Math.min(3, Math.max(1, window.devicePixelRatio));
	const width = Math.round(entry.contentRect.width * scale);
	const height = Math.round(entry.contentRect.height * scale);
	// exact on a screen scaled to 125%, where rounding it ourselves can be one off
	const exact = entry.devicePixelContentBoxSize?.[0];
	if (
		exact &&
		Math.abs(exact.inlineSize - width) <= 2 &&
		Math.abs(exact.blockSize - height) <= 2
	) {
		return { width: exact.inlineSize, height: exact.blockSize, scale };
	}
	return { width, height, scale };
}

export default function PixelPhoto({
	src,
	real,
	pointer,
	share,
	className
}: {
	src: string;
	real: boolean;
	pointer?: RefObject<Spot | null>;
	share?: number;
	className?: string;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const resolverRef = useRef<Resolver | null>(null);
	const timeRef = useRef(0);
	const [cutout, setCutout] = useState<Cutout | null>(null);
	const [box, setBox] = useState<Size | null>(null);
	const [picture, setPicture] = useState<Picture | null>(null);

	useEffect(() => {
		const loading = new Image();
		loading.onload = () => setCutout(cutOut(loading));
		loading.src = src;
		return () => {
			loading.onload = null;
		};
	}, [src]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setBox(sizeOf(entry));
		});
		try {
			observer.observe(canvas, { box: 'device-pixel-content-box' });
		} catch {
			// not in Safari
			observer.observe(canvas);
		}
		return () => observer.disconnect();
	}, []);

	const cell = box ? Math.max(1, Math.round(block * box.scale)) : 0;
	const high = box && cutout ? Math.min(box.height, box.width / cutout.aspect) : 0;
	const rows = high ? Math.max(8, 2 * Math.floor(high / cell / 2)) : 0;

	useEffect(() => {
		if (!cutout || !rows) return;
		setPicture(preparePicture(cutout, rows, cell, share));
	}, [cell, cutout, rows, share]);

	useEffect(() => {
		const canvas = canvasRef.current;
		const context = canvas?.getContext('2d');
		if (!canvas || !context || !picture || !box) return;
		// the canvas has the screen's own pixels and the picture sits on whole ones, so nothing is stretched
		canvas.width = box.width;
		canvas.height = box.height;
		context.translate(
			Math.floor((box.width - picture.width) / 2),
			Math.floor((box.height - picture.height) / 2)
		);
		const resolver = createResolver(context, picture);
		resolver.aim(spotOn(canvas, picture));
		resolver.draw(timeRef.current);
		resolverRef.current = resolver;
	}, [box, picture]);

	// one clock walking to its goal, so turning round half way never jumps
	useEffect(() => {
		const canvas = canvasRef.current;
		const resolver = resolverRef.current;
		const goal = real ? 1 : 0;
		if (!canvas || !resolver || !picture || timeRef.current === goal) return;
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (timeRef.current === 0 || timeRef.current === 1) {
			resolver.aim(spotOn(canvas, picture, pointer?.current));
		}
		let before: number | null = null;
		let frame = requestAnimationFrame(function step(now) {
			const passed = calm ? Infinity : now - (before ?? now - 16);
			before = now;
			timeRef.current = real
				? Math.min(1, timeRef.current + passed / arriving)
				: Math.max(0, timeRef.current - passed / leaving);
			// smoothing only once it is all real, or the blocks go soft on the way
			canvas.style.imageRendering = timeRef.current === 1 ? 'auto' : 'pixelated';
			resolver.draw(timeRef.current);
			if (timeRef.current !== goal) frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [picture, pointer, real]);

	return (
		<canvas
			ref={canvasRef}
			aria-hidden="true"
			style={{ imageRendering: 'pixelated' }}
			className={className}
		/>
	);
}
