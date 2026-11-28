import StreakColumn from "./streak/StreakColumn";
import { loadStreakStats } from "./streak/streakStats";

export default async function StreakCard({ userId }: { userId: string }) {
  const stats = await loadStreakStats(userId).catch(() => null);
  return <StreakColumn stats={stats} />;
}
