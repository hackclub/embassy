import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guidePictureSize } from './guidePictureSize';

const root = mkdtempSync(join(tmpdir(), 'guidePictures-'));
mkdirSync(join(root, 'public', 'guides'), { recursive: true });
afterAll(() => rmSync(root, { recursive: true, force: true }));

function webp(chunk: string, fill: (header: Buffer) => void): string {
	const header = Buffer.alloc(30);
	header.write('RIFF', 0);
	header.write('WEBP', 8);
	header.write(chunk, 12);
	fill(header);
	const name = `${chunk.trim()}.webp`;
	writeFileSync(join(root, 'public', 'guides', name), header);
	return `/guides/${name}`;
}

test('reads a lossy header', () => {
	const src = webp('VP8 ', (header) => {
		header.writeUInt16LE(640, 26);
		header.writeUInt16LE(480, 28);
	});
	expect(guidePictureSize(src, root)).toEqual({ width: 640, height: 480 });
});

test('reads a lossless header', () => {
	const src = webp('VP8L', (header) => header.writeUInt32LE(799 | (599 << 14), 21));
	expect(guidePictureSize(src, root)).toEqual({ width: 800, height: 600 });
});

test('reads an extended header', () => {
	const src = webp('VP8X', (header) => {
		header.writeUIntLE(1919, 24, 3);
		header.writeUIntLE(1079, 27, 3);
	});
	expect(guidePictureSize(src, root)).toEqual({ width: 1920, height: 1080 });
});

test('gives nothing for a missing file or a path outside the guides', () => {
	expect(guidePictureSize('/guides/none.webp', root)).toBeNull();
	expect(guidePictureSize('/guides/../guides/VP8.webp', root)).toBeNull();
	expect(guidePictureSize('/start/VP8.webp', root)).toBeNull();
	expect(guidePictureSize('https://example.com/guides/VP8.webp', root)).toBeNull();
});
