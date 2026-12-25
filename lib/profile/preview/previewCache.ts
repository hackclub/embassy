export type Render = { bytes: Uint8Array<ArrayBuffer>; complete: boolean };

export class PreviewBusyError extends Error {}

export function createRenderCache({
	maxBytes = 32 * 1024 * 1024,
	maxEntries = 200,
	keepMs = 60 * 60 * 1000,
	// one with a picture missing is tried again soon
	keepIncompleteMs = 60 * 1000,
	maxRunning = 2,
	maxWaiting = 40,
	now = Date.now
} = {}) {
	const kept = new Map<string, { bytes: Uint8Array<ArrayBuffer>; expiresAt: number }>();
	const pending = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
	const waiting: (() => void)[] = [];
	let running = 0;
	let size = 0;

	function drop(key: string) {
		size -= kept.get(key)?.bytes.byteLength ?? 0;
		kept.delete(key);
	}

	function keep(key: string, { bytes, complete }: Render) {
		drop(key);
		if (bytes.byteLength > maxBytes) return;
		kept.set(key, { bytes, expiresAt: now() + (complete ? keepMs : keepIncompleteMs) });
		size += bytes.byteLength;
		for (const oldest of kept.keys()) {
			if (size <= maxBytes && kept.size <= maxEntries) break;
			drop(oldest);
		}
	}

	async function inTurn<Value>(work: () => Promise<Value>): Promise<Value> {
		if (running >= maxRunning) {
			if (waiting.length >= maxWaiting) throw new PreviewBusyError();
			await new Promise<void>((resolve) => waiting.push(resolve));
		} else running++;
		try {
			return await work();
		} finally {
			// a waiting render takes over this place
			const next = waiting.shift();
			if (next) next();
			else running--;
		}
	}

	return function cached(key: string, render: () => Promise<Render>) {
		const hit = kept.get(key);
		if (hit && hit.expiresAt > now()) {
			kept.delete(key);
			kept.set(key, hit);
			return Promise.resolve(hit.bytes);
		}
		let load = pending.get(key);
		if (!load) {
			load = inTurn(render)
				.then((result) => {
					keep(key, result);
					return result.bytes;
				})
				.finally(() => pending.delete(key));
			pending.set(key, load);
		}
		return load;
	};
}
