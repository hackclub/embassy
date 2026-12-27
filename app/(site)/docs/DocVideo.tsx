'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { DocVideo as Video } from '@/lib/docs';
import look from './docVideo.module.css';

const shapes = {
	play: 'M2 0h2v1H2zM2 1h4v1H2zM2 2h6v1H2zM2 3h8v2H2zM2 5h6v1H2zM2 6h4v1H2zM2 7h2v1H2z',
	pause: 'M2 0h3v8H2zM7 0h3v8H7z',
	full: 'M1 0h4v2H3v1H1zM7 0h4v3H9V2H7zM1 5h2v1h2v2H1zM9 5h2v3H7V6h2z'
};

function Shape({ name, size }: { name: keyof typeof shapes; size: number }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 12 8"
			width={size}
			height={(size / 12) * 8}
			fill="currentColor"
			shapeRendering="crispEdges"
		>
			<path d={shapes[name]} />
		</svg>
	);
}

function clock(seconds: number): string {
	const whole = Math.floor(seconds);
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

type IphoneVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export default function DocVideo({ src, poster, title, seconds }: Video) {
	const frame = useRef<HTMLDivElement>(null);
	const player = useRef<IphoneVideo>(null);
	const [state, setState] = useState<'waiting' | 'blocked' | 'playing' | 'paused'>('waiting');
	const [at, setAt] = useState(0);
	const [near, setNear] = useState(false);
	const resting = useRef<ReturnType<typeof setTimeout>>(undefined);

	function play() {
		player.current?.play().catch((error: Error) => {
			if (error.name === 'NotAllowedError') setState('blocked');
		});
	}

	useEffect(() => {
		if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) play();
		return () => clearTimeout(resting.current);
	}, []);

	function moved(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		clearTimeout(resting.current);
		setNear(true);
		resting.current = setTimeout(() => setNear(false), 2500);
	}

	function toggle() {
		if (player.current?.paused) play();
		else player.current?.pause();
	}

	function toggleFull() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else if (frame.current?.requestFullscreen) frame.current.requestFullscreen().catch(() => {});
		// iphones can only put the video itself on the full screen
		else player.current?.webkitEnterFullscreen?.();
	}

	function seek(to: number) {
		if (player.current) player.current.currentTime = to;
		setAt(to);
	}

	const playing = state === 'playing';

	return (
		<div
			ref={frame}
			className={look.frame}
			data-state={state}
			data-near={near}
			onPointerMove={moved}
			onPointerLeave={() => setNear(false)}
		>
			<video
				ref={player}
				src={src}
				poster={poster}
				aria-label={title}
				width={1920}
				height={1080}
				preload="metadata"
				muted
				loop
				playsInline
				onClick={toggle}
				onPlay={() => setState('playing')}
				onPause={() => setState('paused')}
				onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
			/>
			<div className={look.controls}>
				<div className={look.row}>
					<button
						type="button"
						onClick={toggle}
						aria-label={playing ? 'Pause' : 'Play'}
						className={look.button}
					>
						<Shape name={playing ? 'pause' : 'play'} size={36} />
					</button>
					<span aria-hidden="true" className={look.time}>
						{clock(at)} / {clock(seconds)}
					</span>
					<button
						type="button"
						onClick={toggleFull}
						aria-label="Full screen"
						className={`${look.button} ${look.last}`}
					>
						<Shape name="full" size={36} />
					</button>
				</div>
				<div
					className={look.bar}
					style={{ '--played': Math.min(1, at / seconds) } as CSSProperties}
				>
					<input
						type="range"
						min={0}
						max={seconds}
						step={1}
						value={at}
						onChange={(event) => seek(Number(event.target.value))}
						aria-label="Where in the video"
						aria-valuetext={`${clock(at)} of ${clock(seconds)}`}
					/>
				</div>
			</div>
		</div>
	);
}
