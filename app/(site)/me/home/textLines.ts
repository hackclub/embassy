// every line of text on a card, measured from the card's own corner
export function textLines(card: HTMLElement): DOMRect[] {
	const { left, top } = card.getBoundingClientRect();
	const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	const lines: DOMRect[] = [];
	while (texts.nextNode()) {
		// words folded away inside the streak title still have a size, so leave them out
		if (!texts.currentNode.parentElement?.offsetWidth) continue;
		range.selectNodeContents(texts.currentNode);
		for (const line of range.getClientRects()) {
			lines.push(new DOMRect(line.x - left, line.y - top, line.width, line.height));
		}
	}
	return lines;
}

// 0 on the words, 1 once well away from them
export function awayFromText(lines: DOMRect[], x: number, y: number): number {
	let nearest = Infinity;
	for (const line of lines) {
		const aside = Math.max(line.left - x, x - line.right, 0);
		const above = Math.max(line.top - y, y - line.bottom, 0);
		nearest = Math.min(nearest, Math.hypot(aside, above));
	}
	return Math.min(1, Math.max(0, (nearest - 12) / 24));
}
