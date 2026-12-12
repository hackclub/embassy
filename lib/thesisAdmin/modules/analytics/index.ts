import type { BreakdownEntry } from "@/lib/analytics";
import { loadAnalytics } from "@/lib/services/analytics.service";
import { loadTraffic } from "@/lib/services/traffic.service";
import { loadUserAnalytics } from "@/lib/services/userAnalytics.service";
import { defineModule, defineRoute } from "../../module";
import { ok } from "../../types";
import { fields, optional } from "../../validation";

type RangeValue = "7d" | "30d" | "all";

const rangeDays: Record<RangeValue, number | null> = {
  "7d": 7,
  "30d": 30,
  all: null,
};

interface Column {
  key: string;
  label: string;
  unit: string;
}

function table(
  key: string,
  label: string,
  columns: Column[],
  rows: Record<string, unknown>[],
) {
  return { key, label, columns, rows };
}

const labelCount: Column[] = [
  { key: "label", label: "Label", unit: "text" },
  { key: "count", label: "Count", unit: "count" },
];

function breakdownTable(
  key: string,
  label: string,
  entries: readonly BreakdownEntry[],
) {
  return table(
    key,
    label,
    labelCount,
    entries.map((entry) => ({ label: entry.label, count: entry.count })),
  );
}

function trimPoints<Point>(points: Point[], days: number | null): Point[] {
  return days === null ? points : points.slice(-days);
}

export async function buildAnalytics(range: RangeValue) {
  const days = rangeDays[range];
  const [snapshot, traffic, users] = await Promise.all([
    loadAnalytics(null),
    loadTraffic(),
    loadUserAnalytics(),
  ]);
  const series = [
    ...snapshot.series.map((entry) => ({
      key: entry.key,
      label: entry.label,
      unit: "count",
      points: trimPoints(entry.points, days).map((point) => ({
        day: point.day,
        value: point.count,
      })),
    })),
    {
      key: "page_views",
      label: "Page views",
      unit: "count",
      points: trimPoints(traffic.series.views, days).map((point) => ({
        day: point.day,
        value: point.count,
      })),
    },
    {
      key: "visitors",
      label: "Visitors",
      unit: "count",
      points: trimPoints(traffic.series.visitors, days).map((point) => ({
        day: point.day,
        value: point.count,
      })),
    },
  ];
  const funnelColumns: Column[] = [
    { key: "label", label: "Step", unit: "text" },
    { key: "count", label: "People", unit: "count" },
    { key: "share", label: "Share of the first step", unit: "ratio" },
    { key: "step_share", label: "Share of the step above", unit: "ratio" },
  ];
  const funnelRows = (steps: typeof snapshot.funnel) =>
    steps.map((step) => ({
      label: step.label,
      count: step.count,
      share: step.share,
      step_share: step.stepShare,
    }));
  const tables = [
    table(
      "funnel",
      "Participant funnel",
      funnelColumns,
      funnelRows(snapshot.funnel),
    ),
    table(
      "traffic_funnel",
      "Site to shop to shipped",
      funnelColumns,
      funnelRows(traffic.funnel),
    ),
    breakdownTable(
      "submission_statuses",
      "Submissions by status",
      snapshot.submissionStatuses,
    ),
    breakdownTable(
      "passport_stages",
      "Passport orders by stage",
      snapshot.orderStates,
    ),
    breakdownTable("shop_statuses", "Shop orders", snapshot.shopStatuses),
    breakdownTable("roles", "Accounts by role", snapshot.roles),
    breakdownTable(
      "discovery_sources",
      "How people found us",
      snapshot.discoverySources,
    ),
    breakdownTable("top_pages", "Most visited pages", traffic.pages),
    breakdownTable("credit_buckets", "Stamp balances", users.credits.buckets),
    table(
      "cohorts",
      "Signup cohorts",
      [
        { key: "month", label: "Month", unit: "text" },
        { key: "joined", label: "Joined", unit: "count" },
        {
          key: "logged_recently",
          label: "Logged time recently",
          unit: "count",
        },
        { key: "submitted", label: "Submitted", unit: "count" },
      ],
      users.cohorts.map((cohort) => ({
        month: cohort.month,
        joined: cohort.joined,
        logged_recently: cohort.loggedRecently,
        submitted: cohort.submitted,
      })),
    ),
    table("reachability", "Slack reachability", labelCount, [
      { label: "Slack linked", count: users.reachability.slackLinked },
      { label: "In the channel", count: users.reachability.channelJoined },
      { label: "DMs off", count: users.reachability.dmsOff },
      { label: "Unreachable", count: users.reachability.unreachable },
      { label: "Not linked", count: users.reachability.notLinked },
    ]),
  ];
  return { range, series, tables };
}

export const analyticsModule = defineModule({
  key: "analytics",
  actions: ["get"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/analytics",
      action: "get",
      query: { range: optional(fields.oneOf(["7d", "30d", "all"] as const)) },
      handler: async ({ query }) =>
        ok(await buildAnalytics(query.range ?? "30d")),
    }),
  ],
});
