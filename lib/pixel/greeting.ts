/**
 * Contextual, time-of-day greeting for the /me profile surface.
 *
 * Deterministic per visit window (day + hour + 20-minute block) so the page
 * doesn't reshuffle on every re-render, but rotates through each bucket's
 * phrases over a session. `{name}` templates only surface when the account
 * actually provides a display name; nameless phrases (like "Late night
 * session") intentionally carry none.
 */

const MORNING = [
  "Good morning, {name}",
  "Morning session",
  "Starting the day, {name}",
  "Welcome back, {name}",
];

const AFTERNOON = [
  "Afternoon session",
  "Back at it, {name}",
  "What's new, {name}?",
  "Welcome back, {name}",
];

const EVENING = [
  "Evening session",
  "Good evening, {name}",
  "Back at it, {name}",
];

const LATE_NIGHT = [
  "Late night session",
  "Late night session",
  "Night session",
  "Still building?",
  "After hours",
  "What's on your mind tonight?",
];

const GENERIC = [
  "Welcome back",
  "Another session",
  "What's on your mind?",
];

function seedFrom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pickGreeting(
  now: Date = new Date(),
  name: string | null,
): string {
  const hour = now.getHours();
  const weekday = now.getDay(); // 0 Sun … 6 Sat

  let pool: string[];
  if (hour >= 22 || hour < 5) pool = LATE_NIGHT;
  else if (hour < 12) pool = MORNING;
  else if (hour < 17) pool = AFTERNOON;
  else pool = EVENING;

  // sprinkle in generic session phrases ~third of the time
  const buckets = [...pool];
  const seed = seedFrom(
    `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${hour}-${Math.floor(now.getMinutes() / 20)}`,
  );
  if (seed % 3 === 0) buckets.push(...GENERIC);

  // day-of-week flavor: dedicated pools, no name templating needed
  const dayName = weekday === 0 ? "Sunday session" : weekday === 6 ? "Saturday session" : null;
  const dayPool = dayName
    ? [dayName, dayName, "Weekend session", ...buckets]
    : buckets;

  const withName = dayPool.filter((t) => name || !t.includes("{name}"));
  const chosen =
    (withName.length ? withName : dayPool)[seed % (withName.length || dayPool.length)]!;

  return name ? chosen.replace("{name}", name) : chosen;
}
