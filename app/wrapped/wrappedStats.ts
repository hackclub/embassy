import { longestStreak, qualifyingDays } from "@/lib/daily-streak";
import { summariseShips, type ShipRow, type ShipStats } from "@/app/(site)/me/streak/shipStats";

export type WrappedShipRow = ShipRow & { projectTitle: string | null };

export type WrappedOrderRow = {
  itemName: string;
  quantity: number;
  creditsSpent: number;
  status: string;
};

export type WrappedInput = {
  days: { day: string; seconds: number }[];
  ships: WrappedShipRow[];
  projectsStarted: number;
  journalEntries: { content: string }[];
  stampsEarned: number;
  orders: WrappedOrderRow[];
  votes: number;
  referrals: number;
  usersAhead: number | null;
  usersRanked: number | null;
};

export type WrappedPersona = "shipper" | "marathoner" | "journaler" | "shopper" | "explorer";

export type WrappedStats = {
  loggedHours: number;
  activeDays: number;
  longestStreak: number;
  busiestDay: { day: string; hours: number } | null;
  favouriteWeekday: { weekday: string; hours: number } | null;
  monthlyHours: { month: string; hours: number }[];
  ships: ShipStats;
  topProject: { title: string; hours: number } | null;
  projectsStarted: number;
  journalEntries: number;
  journalWords: number;
  stampsEarned: number;
  stampsSpent: number;
  orders: number;
  favouriteItem: string | null;
  votes: number;
  referrals: number;
  topPercent: number | null;
  persona: WrappedPersona;
};

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// a percentile over a handful of people reads as nonsense
export const minRankedForPercent = 20;

function roundHours(seconds: number): number {
  return Math.round((seconds / 3600) * 10) / 10;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function topPercentOf(usersAhead: number | null, usersRanked: number | null): number | null {
  if (usersAhead === null || usersRanked === null) return null;
  if (usersRanked < minRankedForPercent || usersAhead >= usersRanked) return null;
  const percent = Math.max(1, Math.ceil(((usersAhead + 1) / usersRanked) * 100));
  // "top 96%" reads as a dig, so only the top half gets a percentile
  return percent <= 50 ? percent : null;
}

export function pickPersona(stats: Omit<WrappedStats, "persona">): WrappedPersona {
  if (stats.ships.approved >= 3) return "shipper";
  if (stats.longestStreak >= 14) return "marathoner";
  if (stats.journalEntries >= 10) return "journaler";
  if (stats.orders >= 3) return "shopper";
  return "explorer";
}

export function summariseWrapped(input: WrappedInput): WrappedStats {
  const activeRows = input.days.filter((row) => Number.isFinite(row.seconds) && row.seconds > 0);
  const secondsByDay = new Map(activeRows.map((row) => [row.day, row.seconds]));
  const totalSeconds = activeRows.reduce((sum, row) => sum + row.seconds, 0);

  let busiest: { day: string; seconds: number } | null = null;
  const weekdaySeconds = new Array<number>(7).fill(0);
  const monthSeconds = new Map<string, number>();
  for (const row of activeRows) {
    if (!busiest || row.seconds > busiest.seconds || (row.seconds === busiest.seconds && row.day < busiest.day)) {
      busiest = row;
    }
    const weekday = new Date(`${row.day}T00:00:00.000Z`).getUTCDay();
    weekdaySeconds[weekday] = (weekdaySeconds[weekday] ?? 0) + row.seconds;
    const month = row.day.slice(0, 7);
    monthSeconds.set(month, (monthSeconds.get(month) ?? 0) + row.seconds);
  }

  let favouriteIndex = -1;
  weekdaySeconds.forEach((seconds, index) => {
    if (seconds > 0 && (favouriteIndex < 0 || seconds > (weekdaySeconds[favouriteIndex] ?? 0))) {
      favouriteIndex = index;
    }
  });
  const favouriteWeekday: WrappedStats["favouriteWeekday"] =
    favouriteIndex < 0
      ? null
      : {
          weekday: weekdays[favouriteIndex] ?? "",
          hours: roundHours(weekdaySeconds[favouriteIndex] ?? 0),
        };

  const hoursByProject = new Map<string, { title: string; hours: number }>();
  for (const ship of input.ships) {
    if (ship.status !== "ACCEPTED") continue;
    const key = ship.projectId ?? `loose-${ship.id}`;
    const hours = ship.ariApprovedHours ?? ship.hackatimeHours ?? 0;
    const entry = hoursByProject.get(key) ?? { title: ship.projectTitle ?? "untitled project", hours: 0 };
    entry.hours += hours;
    hoursByProject.set(key, entry);
  }
  let topProject: WrappedStats["topProject"] = null;
  for (const entry of hoursByProject.values()) {
    if (entry.hours > 0 && (!topProject || entry.hours > topProject.hours)) {
      topProject = { title: entry.title, hours: Math.round(entry.hours * 10) / 10 };
    }
  }

  const keptOrders = input.orders.filter((order) => order.status !== "CANCELLED");
  const quantityByItem = new Map<string, number>();
  for (const order of keptOrders) {
    quantityByItem.set(order.itemName, (quantityByItem.get(order.itemName) ?? 0) + order.quantity);
  }
  let favouriteItem: string | null = null;
  let favouriteQuantity = 0;
  for (const [itemName, quantity] of quantityByItem) {
    if (quantity > favouriteQuantity) {
      favouriteItem = itemName;
      favouriteQuantity = quantity;
    }
  }

  const stats: Omit<WrappedStats, "persona"> = {
    loggedHours: roundHours(totalSeconds),
    activeDays: activeRows.length,
    longestStreak: longestStreak(qualifyingDays(secondsByDay)),
    busiestDay: busiest ? { day: busiest.day, hours: roundHours(busiest.seconds) } : null,
    favouriteWeekday,
    monthlyHours: [...monthSeconds.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([month, seconds]) => ({ month, hours: roundHours(seconds) })),
    ships: summariseShips(input.ships),
    topProject,
    projectsStarted: input.projectsStarted,
    journalEntries: input.journalEntries.length,
    journalWords: input.journalEntries.reduce((sum, entry) => sum + countWords(entry.content), 0),
    stampsEarned: input.stampsEarned,
    stampsSpent: keptOrders.reduce((sum, order) => sum + order.creditsSpent, 0),
    orders: keptOrders.length,
    favouriteItem,
    votes: input.votes,
    referrals: input.referrals,
    topPercent: totalSeconds > 0 ? topPercentOf(input.usersAhead, input.usersRanked) : null,
  };
  return { ...stats, persona: pickPersona(stats) };
}
