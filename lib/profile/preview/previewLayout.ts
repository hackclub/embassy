export const previewSize = { width: 1200, height: 630 };
export const avatar = { left: 80, top: 205, size: 220 };
export const logo = { left: 944, top: 504, width: 200, height: 78 };

const nameLeft = 352;
const nameRoom = previewSize.width - nameLeft - 80;
const largestName = 112;
const middle = avatar.top + avatar.size / 2;

export function nameLayout(lineWidth: number) {
	const size = Math.min(largestName, Math.floor(nameRoom / lineWidth));
	return {
		size,
		left: nameLeft,
		top: Math.round(middle - size / 2),
		right: nameLeft + lineWidth * size,
		bottom: Math.round(middle + size / 2)
	};
}
