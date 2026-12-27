import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

export type PictureSize = { width: number; height: number };

const seen = new Map<string, { changed: number; size: PictureSize | null }>();

function webpSize(header: Buffer): PictureSize | null {
	if (header.length < 30) return null;
	if (header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WEBP') {
		return null;
	}
	const chunk = header.toString('ascii', 12, 16);
	if (chunk === 'VP8 ') {
		return { width: header.readUInt16LE(26) & 0x3fff, height: header.readUInt16LE(28) & 0x3fff };
	}
	if (chunk === 'VP8L') {
		const bits = header.readUInt32LE(21);
		return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
	}
	if (chunk === 'VP8X') {
		return { width: header.readUIntLE(24, 3) + 1, height: header.readUIntLE(27, 3) + 1 };
	}
	return null;
}

export function guidePictureSize(src: string, root = process.cwd()): PictureSize | null {
	if (!src.startsWith('/guides/') || src.includes('..')) return null;
	const file = join(root, 'public', src);
	try {
		const changed = statSync(file).mtimeMs;
		const known = seen.get(file);
		if (known?.changed === changed) return known.size;
		const header = Buffer.alloc(30);
		const handle = openSync(file, 'r');
		try {
			readSync(handle, header, 0, header.length, 0);
		} finally {
			closeSync(handle);
		}
		const size = webpSize(header);
		seen.set(file, { changed, size });
		return size;
	} catch {
		return null;
	}
}
