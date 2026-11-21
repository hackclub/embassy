import { buildFunnel, formatCount, lastDayKeys, type FunnelStep } from "@/lib/analytics";
import {
	trafficRecentDays,
	trafficWindowDays,
	type TrafficDailyRow,
	type TrafficInputs
} from "./trafficQuery";

export type TrafficPoint = { day: string; count: number };

export type TrafficSnapshot = {
	windowDays: number;
	recentDays: number;
	visitorsInWindow: number;
	viewsInWindow: number;
	visitorsRecently: number;
	viewsRecently: number;
	shopViews: number;
	shopVisitors: number;
	pages: { key: string; label: string; count: number }[];
	series: { views: TrafficPoint[]; visitors: TrafficPoint[] };
	funnel: FunnelStep[];
	ordersFromShop: number;
	fulfilledFromShop: number;
};

function fillSeries(
	rows: TrafficDailyRow[],
	days: string[]
): TrafficSnapshot["series"] {
	const byDay = new Map(rows.map((row) => [row.day, row]));

	return {
		views: days.map((day) => ({
			day,
			count: Number(byDay.get(day)?.views ?? 0)
		})),
		visitors: days.map((day) => ({
			day,
			count: Number(byDay.get(day)?.visitors ?? 0)
		}))
	};
}

export function buildTrafficSnapshot(inputs: TrafficInputs): TrafficSnapshot {
	const totals = inputs.totals[0];
	const recent = inputs.recent[0];
	const shop = inputs.shop[0];
	const funnelRow = inputs.funnel[0];
	const days = lastDayKeys(trafficWindowDays, inputs.now);

	const visitors = Number(totals?.visitors ?? 0);
	const shopVisitors = Number(funnelRow?.shopVisitors ?? shop?.visitors ?? 0);
	const buyers = Number(funnelRow?.buyers ?? 0);
	const fulfilledBuyers = Number(funnelRow?.fulfilledBuyers ?? 0);

	return {
		windowDays: trafficWindowDays,
		recentDays: trafficRecentDays,
		visitorsInWindow: visitors,
		viewsInWindow: Number(totals?.views ?? 0),
		visitorsRecently: Number(recent?.visitors ?? 0),
		viewsRecently: Number(recent?.views ?? 0),
		shopViews: Number(shop?.views ?? 0),
		shopVisitors,
		pages: inputs.pages.map((row) => ({
			key: row.path,
			label: row.path,
			count: Number(row.views)
		})),
		series: fillSeries(inputs.daily, days),
		funnel: buildFunnel([
			{ label: "Visited the site", count: visitors },
			{ label: "Opened the shop", count: shopVisitors },
			{ label: "Placed a shop order", count: buyers },
			{ label: "Order sent to them", count: fulfilledBuyers }
		]),
		ordersFromShop: Number(funnelRow?.orders ?? 0),
		fulfilledFromShop: Number(funnelRow?.fulfilledOrders ?? 0)
	};
}

export function describeShopConversion(snapshot: TrafficSnapshot): string {
	if (snapshot.shopVisitors === 0) {
		return "Nobody has opened the shop in this window yet.";
	}
	return `${formatCount(snapshot.ordersFromShop)} orders from ${formatCount(
		snapshot.shopVisitors
	)} shop visitors, ${formatCount(snapshot.fulfilledFromShop)} already sent.`;
}
