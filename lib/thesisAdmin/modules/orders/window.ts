const dayMs = 86_400_000;
const hourMs = 3_600_000;

export const ageBuckets = [
  { key: "0_3", minDays: 0, maxDays: 3 },
  { key: "3_7", minDays: 3, maxDays: 7 },
  { key: "7_14", minDays: 7, maxDays: 14 },
  { key: "14_30", minDays: 14, maxDays: 30 },
  { key: "30_plus", minDays: 30, maxDays: null },
] as const;

export interface WindowInput {
  now: Date;
  weeks: number;
  targetDays: number;
  openCreatedAt: readonly Date[];
  placedAt: readonly Date[];
  fulfilled: readonly { createdAt: Date; fulfilledAt: Date }[];
}

export function mondayOf(date: Date): Date {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * dayMs);
}

export function windowStart(now: Date, weeks: number): Date {
  return new Date(mondayOf(now).getTime() - (weeks - 1) * 7 * dayMs);
}

function percentile(sorted: readonly number[], fraction: number) {
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const lowerValue = sorted[lower] as number;
  const upperValue = sorted[upper] as number;
  const value = lowerValue + (upperValue - lowerValue) * (position - lower);
  return Math.round(value * 10) / 10;
}

export function buildWindow(input: WindowInput) {
  const { now, weeks, targetDays } = input;
  const start = windowStart(now, weeks);
  const ages = input.openCreatedAt.map(
    (createdAt) => (now.getTime() - createdAt.getTime()) / dayMs,
  );
  const buckets = ageBuckets.map((bucket) => ({
    key: bucket.key,
    min_days: bucket.minDays,
    max_days: bucket.maxDays,
    count: ages.filter(
      (age) =>
        age >= bucket.minDays &&
        (bucket.maxDays === null || age < bucket.maxDays),
    ).length,
  }));
  const oldest = input.openCreatedAt.reduce<Date | null>(
    (current, createdAt) =>
      current === null || createdAt < current ? createdAt : current,
    null,
  );

  const series = Array.from({ length: weeks }, (_, index) => ({
    week: new Date(start.getTime() + index * 7 * dayMs)
      .toISOString()
      .slice(0, 10),
    placed: 0,
    fulfilled: 0,
  }));
  const weekIndex = (date: Date) =>
    Math.floor((date.getTime() - start.getTime()) / (7 * dayMs));
  for (const placedAt of input.placedAt) {
    const row = series[weekIndex(placedAt)];
    if (row) row.placed += 1;
  }
  const inRange = input.fulfilled.filter(
    (order) => order.fulfilledAt >= start && order.fulfilledAt <= now,
  );
  for (const order of inRange) {
    const row = series[weekIndex(order.fulfilledAt)];
    if (row) row.fulfilled += 1;
  }
  const hours = inRange
    .map((order) =>
      Math.max(
        0,
        (order.fulfilledAt.getTime() - order.createdAt.getTime()) / hourMs,
      ),
    )
    .sort((left, right) => left - right);

  return {
    generated_at: now.toISOString(),
    weeks,
    target_days: targetDays,
    open: {
      count: ages.length,
      oldest_at: oldest ? oldest.toISOString() : null,
      past_target: ages.filter((age) => age >= targetDays).length,
      buckets,
    },
    fulfilled: {
      count: inRange.length,
      median_hours: percentile(hours, 0.5),
      p90_hours: percentile(hours, 0.9),
    },
    series,
  };
}
