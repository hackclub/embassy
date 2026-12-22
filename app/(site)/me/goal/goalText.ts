export function wholeHours(seconds: number): number {
  return Math.floor(seconds / 3600);
}

export function hoursAndMinutes(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

const dayMs = 86_400_000;

function counted(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function timeLeft(startsOn: string, endsOn: string, now: Date): string {
  const starts = Date.parse(`${startsOn}T00:00:00Z`);
  const ends = Date.parse(`${endsOn}T00:00:00Z`) + dayMs;
  const waiting = now.getTime() < starts;
  const left = (waiting ? starts : ends) - now.getTime();
  const verb = waiting ? "Starts in" : "Ends in";
  if (left >= 2 * dayMs)
    return `${verb} ${counted(Math.floor(left / dayMs), "day")}`;
  if (left >= 3_600_000)
    return `${verb} ${counted(Math.floor(left / 3_600_000), "hour")}`;
  return `${verb} less than an hour`;
}
