import { summariseWrapped, type WrappedInput, type WrappedStats } from "./wrappedStats";

export type WrappedDemo = "full" | "newcomer";

function demoDays(): WrappedInput["days"] {
  const days: WrappedInput["days"] = [];
  const cursor = new Date("2026-07-10T00:00:00.000Z");
  const end = new Date("2026-12-10T00:00:00.000Z");
  let position = 0;
  while (cursor <= end) {
    // deterministic wobble so the chart has shape without randomness
    const seconds = position % 9 === 4 ? 0 : 1800 + ((position * 2741) % 14400);
    days.push({ day: cursor.toISOString().slice(0, 10), seconds });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    position += 1;
  }
  return days;
}

function shipRow(
  id: string,
  projectId: string,
  projectTitle: string,
  status: string,
  hours: number
): WrappedInput["ships"][number] {
  return {
    id,
    status,
    projectId,
    projectTitle,
    ariApprovedHours: status === "ACCEPTED" ? hours : null,
    hackatimeHours: hours,
    creditsAwarded: status === "ACCEPTED" ? hours * 10 : null
  };
}

const fullInput: WrappedInput = {
  days: demoDays(),
  ships: [
    shipRow("demo-ship-1", "demo-project-1", "pixel weather station", "ACCEPTED", 18.5),
    shipRow("demo-ship-2", "demo-project-2", "terminal chess", "ACCEPTED", 9),
    shipRow("demo-ship-3", "demo-project-1", "pixel weather station", "ACCEPTED", 6),
    shipRow("demo-ship-4", "demo-project-3", "synth in the browser", "SUBMITTED", 12)
  ],
  projectsStarted: 5,
  journalEntries: Array.from({ length: 14 }, (_, position) => ({
    content: "wired up the sensor today and fixed the display flicker ".repeat(position + 2)
  })),
  stampsEarned: 335,
  orders: [
    { itemName: "sticker pack", quantity: 2, creditsSpent: 40, status: "FULFILLED" },
    { itemName: "mechanical keyboard", quantity: 1, creditsSpent: 220, status: "PENDING" },
    { itemName: "sticker pack", quantity: 1, creditsSpent: 20, status: "FULFILLED" },
    { itemName: "hoodie", quantity: 1, creditsSpent: 150, status: "CANCELLED" }
  ],
  votes: 23,
  referrals: 3,
  usersAhead: 41,
  usersRanked: 1200
};

const newcomerInput: WrappedInput = {
  days: [{ day: "2026-12-08", seconds: 2700 }],
  ships: [],
  projectsStarted: 1,
  journalEntries: [],
  stampsEarned: 0,
  orders: [],
  votes: 0,
  referrals: 0,
  usersAhead: 1150,
  usersRanked: 1200
};

export function parseWrappedDemo(value: string | string[] | undefined): WrappedDemo | null {
  if (value === undefined) return null;
  return value === "newcomer" ? "newcomer" : "full";
}

export function demoWrappedStats(demo: WrappedDemo): WrappedStats {
  return summariseWrapped(demo === "newcomer" ? newcomerInput : fullInput);
}
