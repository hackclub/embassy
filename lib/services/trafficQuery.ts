import { prisma } from "@/lib/prisma";
import { addDays, analyticsWindowDays, startOfDay } from "@/lib/analytics";
import { shopPath } from "@/lib/visits";

export const trafficWindowDays = analyticsWindowDays;
export const trafficRecentDays = 7;

export type TrafficDailyRow = { day: string; views: number; visitors: number };
export type TrafficTotalRow = { views: number; visitors: number };
export type TrafficPageRow = { path: string; views: number; visitors: number };
export type TrafficFunnelRow = {
	shopVisitors: number;
	buyers: number;
	orders: number;
	fulfilledOrders: number;
	fulfilledBuyers: number;
};

export async function loadTrafficInputs(now = new Date()) {
	const start = startOfDay(addDays(now, -trafficWindowDays));
	const recentStart = startOfDay(addDays(now, -trafficRecentDays));

	const [daily, totals, recent, pages, shop, funnel] = await Promise.all([
		prisma.$queryRaw<TrafficDailyRow[]>`
			SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS "day",
			       count(*)::int AS "views",
			       count(DISTINCT "visitorId")::int AS "visitors"
			FROM "PageView"
			WHERE "createdAt" >= ${start}
			GROUP BY 1
			ORDER BY 1
		`,
		prisma.$queryRaw<TrafficTotalRow[]>`
			SELECT count(*)::int AS "views",
			       count(DISTINCT "visitorId")::int AS "visitors"
			FROM "PageView"
			WHERE "createdAt" >= ${start}
		`,
		prisma.$queryRaw<TrafficTotalRow[]>`
			SELECT count(*)::int AS "views",
			       count(DISTINCT "visitorId")::int AS "visitors"
			FROM "PageView"
			WHERE "createdAt" >= ${recentStart}
		`,
		prisma.$queryRaw<TrafficPageRow[]>`
			SELECT "path",
			       count(*)::int AS "views",
			       count(DISTINCT "visitorId")::int AS "visitors"
			FROM "PageView"
			WHERE "createdAt" >= ${start}
			GROUP BY 1
			ORDER BY "views" DESC
			LIMIT 10
		`,
		prisma.$queryRaw<TrafficTotalRow[]>`
			SELECT count(*)::int AS "views",
			       count(DISTINCT "visitorId")::int AS "visitors"
			FROM "PageView"
			WHERE "createdAt" >= ${start} AND "path" = ${shopPath}
		`,
		prisma.$queryRaw<TrafficFunnelRow[]>`
			WITH shop_visitors AS (
				SELECT DISTINCT "visitorId"
				FROM "PageView"
				WHERE "createdAt" >= ${start} AND "path" = ${shopPath}
			)
			SELECT (SELECT count(*)::int FROM shop_visitors) AS "shopVisitors",
			       (SELECT count(DISTINCT o."visitorId")::int
			        FROM "ShopOrder" o JOIN shop_visitors v ON v."visitorId" = o."visitorId") AS "buyers",
			       (SELECT count(*)::int
			        FROM "ShopOrder" o JOIN shop_visitors v ON v."visitorId" = o."visitorId") AS "orders",
			       (SELECT count(*)::int
			        FROM "ShopOrder" o JOIN shop_visitors v ON v."visitorId" = o."visitorId"
			        WHERE o."status" = 'FULFILLED') AS "fulfilledOrders",
			       (SELECT count(DISTINCT o."visitorId")::int
			        FROM "ShopOrder" o JOIN shop_visitors v ON v."visitorId" = o."visitorId"
			        WHERE o."status" = 'FULFILLED') AS "fulfilledBuyers"
		`
	]);

	return { now, start, recentStart, daily, totals, recent, pages, shop, funnel };
}

export type TrafficInputs = Awaited<ReturnType<typeof loadTrafficInputs>>;
