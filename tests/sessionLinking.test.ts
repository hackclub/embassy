import { beforeEach, describe, expect, it, mock } from "bun:test";

type UserRow = { id: string; email: string | null; hcaId: string | null };
type LinkRow = { userId: string; provider: string; providerAccountId: string };
type Adapter = Record<string, (...args: never[]) => Promise<unknown>>;
type LoginResult = { user: { id: string }; isNewUser: boolean };

const users: UserRow[] = [];
const links: LinkRow[] = [];
let adapter: Adapter;

mock.module("next-auth", () => ({
	default: (value: { adapter: Adapter }) => {
		adapter = value.adapter;
		return { handlers: {} };
	}
}));
mock.module("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
mock.module("next/server", () => ({ NextResponse: class {} }));
mock.module("@/lib/redis", () => ({ redis: {} }));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));
mock.module("@/lib/prisma", () => ({
	prisma: {
		user: {
			findUnique: async ({ where }: { where: Partial<UserRow> }) =>
				users.find((row) => row.id === where.id || row.email === where.email) ?? null,
			create: async ({ data }: { data: Omit<UserRow, "id"> }) => {
				const row = { ...data, id: `user${users.length + 1}` };
				users.push(row);
				return row;
			}
		},
		account: {
			findUnique: async ({
				where
			}: {
				where: { provider_providerAccountId: Omit<LinkRow, "userId"> };
			}) => {
				const wanted = where.provider_providerAccountId;
				const link = links.find(
					(row) =>
						row.provider === wanted.provider &&
						row.providerAccountId === wanted.providerAccountId
				);
				return link ? { ...link, user: users.find((row) => row.id === link.userId) } : null;
			},
			create: async ({ data }: { data: LinkRow }) => {
				links.push({
					userId: data.userId,
					provider: data.provider,
					providerAccountId: data.providerAccountId
				});
			}
		}
	}
}));

await import("@/auth");

// the package hides this file from its exports, and it is the code that decides who gets linked
const handleLoginPath = new URL(
	"../node_modules/@auth/core/lib/actions/callback/handle-login.js",
	import.meta.url
).href;
const { handleLoginOrRegister } = await import(handleLoginPath);

const login = (identity: string, email: string, sessionUserId?: string): Promise<LoginResult> =>
	handleLoginOrRegister(
		sessionUserId ? "sessionCookie" : undefined,
		{ id: identity, email, hcaId: identity },
		{ provider: "hackclub", providerAccountId: identity, type: "oidc" },
		{
			adapter,
			jwt: { decode: async () => ({ sub: sessionUserId }) },
			events: {},
			cookies: { sessionToken: { name: "session" } },
			session: { strategy: "jwt", maxAge: 60 },
			provider: { allowDangerousEmailAccountLinking: true, account: () => ({}) }
		}
	);

const linkedTo = (identity: string) =>
	links.find((row) => row.providerAccountId === identity)?.userId;

beforeEach(() => {
	users.length = 0;
	links.length = 0;
});

describe("signing in on a browser where someone else is signed in", () => {
	it("gives a new identity its own account", async () => {
		const first = await login("identityOne", "one@example.com");
		const second = await login("identityTwo", "two@example.com", first.user.id);
		expect(second.user.id).not.toBe(first.user.id);
		expect(second.isNewUser).toBe(true);
		expect(linkedTo("identityTwo")).toBe(second.user.id);
		expect(links.filter((row) => row.userId === first.user.id)).toHaveLength(1);
	});

	it("switches to the account an identity already has", async () => {
		const first = await login("identityOne", "one@example.com");
		const second = await login("identityTwo", "two@example.com");
		const again = await login("identityTwo", "two@example.com", first.user.id);
		expect(again.user.id).toBe(second.user.id);
		expect(links).toHaveLength(2);
	});

	it("keeps the same account when the same identity signs in again", async () => {
		const first = await login("identityOne", "one@example.com");
		const again = await login("identityOne", "one@example.com", first.user.id);
		expect(again.user.id).toBe(first.user.id);
		expect(again.isNewUser).toBe(false);
		expect(links).toHaveLength(1);
	});
});
