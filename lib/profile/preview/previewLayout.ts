export const previewSize = { width: 1200, height: 630 };
export const bannerCell = 6;
export const frame = { left: 64, top: 56, border: 12, picture: 200, step: 6 };
export const logo = { left: 916, top: 500, width: 240, height: 94 };

// the font is drawn on a grid of this many dots, so whole pixels per dot keep every edge sharp
const dotsPerLine = 20;
const largestDot = 9;
const nameLeft = 60;
const nameRoom = previewSize.width - nameLeft * 2;
const nameBottom = 534;
const shipsTop = 546;
const logoGap = 10;

export function nameLayout(lineWidth: number) {
	const dot = Math.min(largestDot, Math.floor(nameRoom / (lineWidth * dotsPerLine)));
	const size = dot * dotsPerLine;
	const outline = Math.max(2, Math.round(dot / 3));
	const shadow = Math.max(3, Math.round((dot * 2) / 3));
	const right = nameLeft + lineWidth * size + shadow + outline;
	// a name that reaches over the logo moves up until its tails clear it, its ship line with it
	const lift =
		right > logo.left - logoGap
			? Math.max(0, nameBottom + shadow + outline + logoGap - logo.top)
			: 0;
	return {
		size,
		outline,
		shadow,
		left: nameLeft,
		top: nameBottom - size - lift,
		right,
		bottom: nameBottom - lift + shadow + outline,
		ships: { left: 66, top: shipsTop - lift, size: 40, outline: 2, shadow: 3 }
	};
}

export function shipLine(count: number): string | null {
	if (count === 0) return null;
	return `${count} ${count === 1 ? 'ship' : 'ships'}`;
}
