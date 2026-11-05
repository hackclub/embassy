import { prisma } from "./lib/prisma";
import { dayKeyUTC, STREAK_DAY_SECONDS, summariseStreak, qualifyingDays, currentStreak } from "./lib/daily-streak";
import { querySecondsByUserDay, journaledDayKeysByUser } from "./lib/hackatime-days";

async function main() {
  const uid = "cmu5z5we60000lbgqogqg2cxe";
  
  const byUser = await querySecondsByUserDay();
  const userDaysMap = byUser.get(uid);
  if (!userDaysMap) { console.log("No data"); return; }
  
  const journaled = await journaledDayKeysByUser([uid]);
  const userJournaled = journaled.get(uid) ?? new Set();
  
  console.log("userJournaled has 2026-11-03:", userJournaled.has("2026-11-03"));
  console.log("userJournaled has 2026-11-02:", userJournaled.has("2026-11-02"));
  console.log("userJournaled has 2026-11-01:", userJournaled.has("2026-11-01"));
  console.log("userJournaled size:", userJournaled.size);
  console.log("userJournaled:", [...userJournaled].slice(0, 10));
  
  const today = dayKeyUTC(new Date());
  console.log("\ntoday:", today);
  
  const q = qualifyingDays(userDaysMap, STREAK_DAY_SECONDS, userJournaled);
  console.log("qualifying days count:", q.size);
  console.log("qualifying days includes today:", q.has(today));
  console.log("qualifying days:", [...q].slice(0, 5));
  
  const summary = summariseStreak(userDaysMap, today, STREAK_DAY_SECONDS, userJournaled);
  console.log("\nsummary:", summary);
  console.log("currentStreak:", summary.current);
}
main();
