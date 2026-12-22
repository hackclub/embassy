export const visitCookie = "embassy_visitor";
export const visitCookieMaxAgeSeconds = 60 * 60 * 24 * 365;
export const shopPath = "/me/shop";

const ignoredPrefixes = [
	"/admin",
	"/api",
	"/auth",
	"/monitoring",
	"/oauth",
	"/logout",
	"/track",
	"/recipient",
	"/unsubscribe",
	"/.well-known"
];

const assetPattern = /\.(png|jpe?g|gif|svg|ico|webp|avif|css|js|map|txt|xml|json|woff2?)$/i;

const visitorIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeVisitPath(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const path = raw.split("?")[0]?.split("#")[0] ?? "";
	if (!path.startsWith("/") || path.length > 200 || assetPattern.test(path)) {
		return null;
	}
	const ignored = ignoredPrefixes.some(
		(prefix) => path === prefix || path.startsWith(`${prefix}/`)
	);
	// gift codes are secrets, so only the gift page itself is counted
	return ignored || path.startsWith("/me/gift/") ? null : path;
}

export function isShopPath(path: string): boolean {
	return path === shopPath || path.startsWith(`${shopPath}/`);
}

export function normalizeVisitorId(raw: string | null | undefined): string | null {
	if (!raw || !visitorIdPattern.test(raw)) return null;
	return raw.toLowerCase();
}
