// the width of one line, as a share of the font size. reads a truetype file's own tables
export function readLineWidth(file: Buffer): (text: string) => number {
	const table = (name: string) => {
		for (let index = 0; index < file.readUInt16BE(4); index++) {
			const entry = 12 + index * 16;
			if (file.toString('latin1', entry, entry + 4) === name) {
				return file.subarray(file.readUInt32BE(entry + 8));
			}
		}
		throw new Error(`font_table_missing ${name}`);
	};
	const glyphs = glyphMap(table('cmap'));
	const unitsPerEm = table('head').readUInt16BE(18);
	const longCount = table('hhea').readUInt16BE(34);
	const widths = table('hmtx');
	return (text) => {
		let units = 0;
		for (const character of text) {
			const glyph = glyphs.get(character.codePointAt(0)!) ?? 0;
			units += widths.readUInt16BE(Math.min(glyph, longCount - 1) * 4);
		}
		return units / unitsPerEm;
	};
}

// format 4 only, which covers every character a username can have
function glyphMap(cmap: Buffer): Map<number, number> {
	const glyphs = new Map<number, number>();
	for (let index = 0; index < cmap.readUInt16BE(2); index++) {
		const start = cmap.readUInt32BE(8 + index * 8);
		if (cmap.readUInt16BE(start) !== 4) continue;
		const segments = cmap.readUInt16BE(start + 6) / 2;
		const ends = start + 14;
		const starts = ends + segments * 2 + 2;
		const deltas = starts + segments * 2;
		const offsets = deltas + segments * 2;
		for (let segment = 0; segment < segments; segment++) {
			const first = cmap.readUInt16BE(starts + segment * 2);
			const last = cmap.readUInt16BE(ends + segment * 2);
			const delta = cmap.readUInt16BE(deltas + segment * 2);
			const offset = cmap.readUInt16BE(offsets + segment * 2);
			for (let code = first; code <= last && code !== 0xffff; code++) {
				const raw = offset
					? cmap.readUInt16BE(offsets + segment * 2 + offset + (code - first) * 2)
					: code;
				const glyph = offset && raw === 0 ? 0 : (raw + delta) & 0xffff;
				if (glyph) glyphs.set(code, glyph);
			}
		}
		break;
	}
	return glyphs;
}
