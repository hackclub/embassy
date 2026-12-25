// draws a card at this time, with the mouse at this spot on it when it is near
export type DrawFrame = (seconds: number, mouse: { x: number; y: number } | null) => void;

export const glowReach = 85;

const frameMs = 110;
// while the mouse moves, and a moment longer so its glow can fade
const quickFrameMs = 55;
const quickForMs = 600;
const restAfterMs = 30_000;
const wakeEvents = ['pointermove', 'scroll', 'keydown', 'visibilitychange'] as const;

const cards = new Map<Element, DrawFrame>();
const mouse = { x: -10_000, y: -10_000, movedAt: -quickForMs };
let timer = 0;
let lastSeen = 0;
let lastBeat = 0;

function tick() {
	timer = 0;
	const now = performance.now();
	// a page nobody uses rests until the next move
	if (document.hidden || now - lastSeen > restAfterMs) return;
	const beat = now - lastBeat >= frameMs;
	if (beat) lastBeat = now;
	for (const [card, draw] of cards) {
		const box = card.getBoundingClientRect();
		if (box.bottom < 0 || box.top > window.innerHeight) continue;
		const near =
			mouse.x > box.left - glowReach &&
			mouse.x < box.right + glowReach &&
			mouse.y > box.top - glowReach &&
			mouse.y < box.bottom + glowReach;
		// between two beats only the cards around the mouse are drawn
		if (!beat && !near) continue;
		draw(now / 1000, near ? { x: mouse.x - box.left, y: mouse.y - box.top } : null);
	}
	timer = window.setTimeout(tick, now - mouse.movedAt < quickForMs ? quickFrameMs : frameMs);
}

function wake(event?: Event) {
	lastSeen = performance.now();
	if (event instanceof PointerEvent) {
		mouse.x = event.clientX;
		mouse.y = event.clientY;
		mouse.movedAt = lastSeen;
	}
	timer ||= window.setTimeout(tick, frameMs);
}

// one clock moves all cards. returns what takes this one off it
export function onPixelClock(card: Element, draw: DrawFrame): () => void {
	if (cards.size === 0) {
		for (const name of wakeEvents) document.addEventListener(name, wake, { passive: true });
	}
	cards.set(card, draw);
	wake();
	return () => {
		cards.delete(card);
		if (cards.size > 0) return;
		for (const name of wakeEvents) document.removeEventListener(name, wake);
		window.clearTimeout(timer);
		timer = 0;
	};
}
