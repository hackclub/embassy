// the color an element writes in, as the low bytes of a canvas pixel (blue, green, red)
export function inkOf(element: Element): number {
	const [red = 0, green = 0, blue = 0] = (
		getComputedStyle(element).color.match(/[\d.]+/g) ?? []
	).map(Number);
	return (blue << 16) | (green << 8) | red;
}
