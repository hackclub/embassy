import { afterEach, describe, expect, test } from 'bun:test';
import { uploadImageFile, uploadStatusMessage } from './uploadImage';

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

function stubFetch(handler: () => Response | Promise<Response>) {
	globalThis.fetch = (async () => handler()) as unknown as typeof fetch;
}

const imageFile = new File(['x'], 'photo.png', { type: 'image/png' });

describe('uploadStatusMessage', () => {
	test('maps 413 to the size limit copy', () => {
		expect(uploadStatusMessage(413)).toBe('Image is too large (maximum 5 MB).');
	});

	test('maps 408 to the better connection copy', () => {
		expect(uploadStatusMessage(408)).toBe('Upload timed out. Try again on a better connection.');
	});

	test('maps everything else to the generic copy', () => {
		for (const status of [400, 500, 502, 503]) {
			expect(uploadStatusMessage(status)).toBe('Upload failed. Try again.');
		}
	});
});

describe('uploadImageFile', () => {
	test('returns the public url on success', async () => {
		stubFetch(() => Response.json({ publicUrl: 'https://cdn.example/a.png' }));
		expect(await uploadImageFile(imageFile, 'thumbnails')).toBe('https://cdn.example/a.png');
	});

	test('maps a proxy html 413 to the size copy instead of a json parse error', async () => {
		stubFetch(() => new Response('<html>too big</html>', { status: 413 }));
		await expect(uploadImageFile(imageFile, 'thumbnails')).rejects.toThrow(
			'Image is too large (maximum 5 MB).'
		);
	});

	test('maps a proxy html 502 to the generic copy', async () => {
		stubFetch(() => new Response('<html>bad gateway</html>', { status: 502 }));
		await expect(uploadImageFile(imageFile, 'thumbnails')).rejects.toThrow(
			'Upload failed. Try again.'
		);
	});

	test('prefers the error the server sent', async () => {
		stubFetch(() => Response.json({ error: 'Unsupported image type.' }, { status: 400 }));
		await expect(uploadImageFile(imageFile, 'thumbnails')).rejects.toThrow(
			'Unsupported image type.'
		);
	});

	test('maps a timeout to the better connection copy', async () => {
		stubFetch(() => {
			throw new DOMException('timed out', 'TimeoutError');
		});
		await expect(uploadImageFile(imageFile, 'thumbnails')).rejects.toThrow(
			'Upload timed out. Try again on a better connection.'
		);
	});

	test('maps a dropped connection to the generic copy', async () => {
		stubFetch(() => {
			throw new TypeError('network error');
		});
		await expect(uploadImageFile(imageFile, 'thumbnails')).rejects.toThrow(
			'Upload failed. Try again.'
		);
	});
});
