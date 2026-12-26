import { beforeEach, describe, expect, it, mock } from "bun:test";

type Token = Record<string, unknown>;
type Config = {
	callbacks: { jwt(args: { token: Token; user?: Token }): Promise<Token | null> };
	events: { signOut(event: { token: Token }): Promise<void> };
};

const store = new Map<string, string>();
const ttls: number[] = [];
let redisDown = false;
let bannedAt: Date | null = null;
let config: Config;

mock.module("next-auth", () => ({
	default: (value: Config) => {
		config = value;
		return { handlers: {} };
	}
}));
mock.module("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
mock.module("next/server", () => ({ NextResponse: class {} }));
mock.module("@/lib/redis", () => ({
	redis: {
		set: async (key: string, value: string, _mode: string, ttl: number) => {
			store.set(key, value);
			ttls.push(ttl);
		},
		get: async () => null,
		exists: async (key: string) => {
			if (redisDown) throw new Error("down");
			return store.has(key) ? 1 : 0;
		}
	}
}));
mock.module("@/lib/prisma", () => ({
	prisma: { user: { findUnique: async () => ({ discoverySource: "x", bannedAt }) } }
}));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));

await import("@/auth");

// auth.js gives every encode a fresh jti
const reEncoded = (token: Token) => ({ ...token, jti: crypto.randomUUID() });
const signIn = async () => (await config.callbacks.jwt({ token: {}, user: { id: "u1" } }))!;
const use = (token: Token) => config.callbacks.jwt({ token: reEncoded(token) });

beforeEach(() => {
	store.clear();
	ttls.length = 0;
	redisDown = false;
	bannedAt = null;
});

describe("sign out", () => {
	it("ends the session for every token that shares it", async () => {
		const first = await signIn();
		const later = (await use(first))!;
		expect(later.sid).toBe(first.sid);
		await config.events.signOut({ token: reEncoded(later) });
		expect(await use(first)).toBeNull();
		expect(await use(later)).toBeNull();
		expect(ttls).toEqual([30 * 24 * 60 * 60]);
	});

	it("leaves other sessions signed in", async () => {
		const first = await signIn();
		const second = await signIn();
		await config.events.signOut({ token: first });
		expect(await use(second)).not.toBeNull();
	});

	it("keeps an older token signed in and gives it an id", async () => {
		const token = (await use({ id: "u1" }))!;
		expect(token.sid).toMatch(/^[0-9a-f]{32}$/);
		await config.events.signOut({ token });
		expect(await use(token)).toBeNull();
	});

	it("keeps people signed in while redis is failing, but not banned ones", async () => {
		const token = await signIn();
		redisDown = true;
		expect(await use(token)).not.toBeNull();
		bannedAt = new Date();
		expect(await use(token)).toBeNull();
	});
});
