import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readLineWidth } from './fontMetrics';

let loaded: Promise<{ data: Buffer; lineWidth: (text: string) => number }> | undefined;

// next.config.ts names the folder too, so the file is part of the standalone build
export function previewFont() {
	loaded ??= readFile(path.join(process.cwd(), 'lib/profile/preview/fonts/PolySansNames.otf')).then(
		(data) => ({ data, lineWidth: readLineWidth(data) })
	);
	loaded.catch(() => (loaded = undefined));
	return loaded;
}
