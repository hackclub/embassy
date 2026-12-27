'use client';

import { useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import type { Spot } from './resolve';

export function useRealLook() {
	const [real, setReal] = useState(false);
	// where it came in or went out, the change starts there
	const pointer = useRef<Spot | null>(null);
	const inside = useRef(false);

	const turn = (event: PointerEvent, next: boolean) => {
		pointer.current = { x: event.clientX, y: event.clientY };
		setReal(next);
	};

	const handlers = {
		// react sends no enter when a card appears under a pointer that is already there
		onPointerOver: (event: PointerEvent) => {
			if (event.pointerType !== 'mouse' || inside.current) return;
			inside.current = true;
			turn(event, true);
		},
		onPointerDown: (event: PointerEvent) => turn(event, true),
		onPointerUp: (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') turn(event, false);
		},
		onPointerCancel: () => setReal(false),
		onPointerLeave: (event: PointerEvent) => {
			inside.current = false;
			turn(event, false);
		},
		onFocus: (event: FocusEvent) => {
			if (!event.currentTarget.matches(':focus-visible')) return;
			pointer.current = null;
			setReal(true);
		},
		onBlur: () => setReal(false)
	};

	return { real, pointer, handlers };
}
