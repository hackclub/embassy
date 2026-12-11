export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export function pluralize(value: number, singular: string, plural = `${singular}s`): string {
  return `${formatCount(value)} ${value === 1 ? singular : plural}`;
}

export function formatHours(value: number): string {
  return pluralize(value, "hour");
}

export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00.000Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  });
}

export function formatMonth(month: string): string {
  return new Date(`${month}-01T00:00:00.000Z`).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC"
  });
}

export const wrappedYear = 2026;

export function range(count: number): number[] {
  return [...Array(Math.max(0, count)).keys()];
}

export function formatDayParts(day: string): { weekday: string; month: string; dayOfMonth: number } {
  const date = new Date(`${day}T00:00:00.000Z`);
  return {
    weekday: date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
    month: date.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }),
    dayOfMonth: date.getUTCDate()
  };
}
