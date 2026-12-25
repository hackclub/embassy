import { describe, expect, it } from 'bun:test';
import { createRenderCache, PreviewBusyError } from './previewCache';

const picture = (complete = true) => ({ bytes: new Uint8Array(10), complete });

function held() {
	let release = () => {};
	const promise = new Promise<ReturnType<typeof picture>>((resolve) => {
		release = () => resolve(picture());
	});
	return { render: () => promise, release };
}

describe('preview render cache', () => {
	it('shares one render between requests at once and keeps it', async () => {
		const cached = createRenderCache();
		let renders = 0;
		const render = async () => {
			renders++;
			return picture();
		};
		await Promise.all([cached('a', render), cached('a', render)]);
		await cached('a', render);
		expect(renders).toBe(1);
	});

	it('forgets the oldest past its size and an incomplete one soon', async () => {
		let time = 0;
		const cached = createRenderCache({ maxBytes: 20, now: () => time });
		let renders = 0;
		const render = (complete: boolean) => async () => {
			renders++;
			return picture(complete);
		};
		for (const key of ['a', 'b', 'c', 'a']) await cached(key, render(true));
		expect(renders).toBe(4);
		await cached('d', render(false));
		time += 2 * 60 * 1000;
		await cached('d', render(false));
		await cached('a', render(true));
		expect(renders).toBe(6);
	});

	it('limits renders at once and turns away a long queue', async () => {
		const cached = createRenderCache({ maxRunning: 1, maxWaiting: 1 });
		const first = held();
		let secondStarted = false;
		const one = cached('a', first.render);
		const two = cached('b', async () => {
			secondStarted = true;
			return picture();
		});
		expect(cached('c', first.render)).rejects.toBeInstanceOf(PreviewBusyError);
		expect(secondStarted).toBe(false);
		first.release();
		await Promise.all([one, two]);
		expect(secondStarted).toBe(true);
	});
});
