import type { Prisma } from "@/generated/prisma/client";

const minimumReshipSeconds = 2 * 3600;

export const progressAttestationMissing =
  "Tick the box to confirm you've made significant progress since your last ship.";

export const permanentlyRejectedMessage =
  "This project was permanently rejected, so it can't be shipped again.";

// null means the maker has no approved ship of this project yet
export async function reshipBaselineHours(
  db: Prisma.TransactionClient,
  projectId: string,
  userId: string,
): Promise<number | null> {
  const approvedShips = await db.submission.findMany({
    where: { projectId, userId, status: "ACCEPTED" },
    select: { hackatimeHours: true, ariApprovedHours: true },
  });
  if (approvedShips.length === 0) return null;
  // a reship stores only its new hours, so the sum is the total at the last approved ship
  return approvedShips.reduce(
    (total, ship) =>
      total + Math.max(ship.hackatimeHours ?? 0, ship.ariApprovedHours ?? 0),
    0,
  );
}

export function newSecondsSince(
  trackedSeconds: number,
  baselineHours: number,
): number {
  return Math.max(0, Math.round(trackedSeconds - baselineHours * 3600));
}

export function shortOfReshipProgress(newSeconds: number): string | null {
  if (newSeconds >= minimumReshipSeconds) return null;
  const newMinutes = Math.floor(newSeconds / 60);
  const tracked = `${Math.floor(newMinutes / 60)}h ${newMinutes % 60}m`;
  return `You need at least 2 new hours tracked on Hackatime since your last approved ship to ship again. You have ${tracked} so far.`;
}

type ReshipHours = {
  reshipBaselineHours?: number | null;
  hackatimeHours: number | null;
  hackatimeWaived?: boolean;
};

// the reviewer sees the whole hackatime total, so a reship never pays past its own new hours
export function capToReshipHours(hours: number, ship: ReshipHours): number;
export function capToReshipHours(
  hours: number | undefined,
  ship: ReshipHours,
): number | undefined;
export function capToReshipHours(
  hours: number | undefined,
  ship: ReshipHours,
): number | undefined {
  if (hours === undefined || ship.reshipBaselineHours == null || ship.hackatimeWaived) {
    return hours;
  }
  return Math.min(hours, ship.hackatimeHours ?? 0);
}

export function reshipReviewerNote(ship: ReshipHours): string | null {
  if (ship.reshipBaselineHours == null) return null;
  const earlier = Math.round(ship.reshipBaselineHours * 10) / 10;
  const fresh =
    ship.hackatimeHours == null
      ? ""
      : ` Only about ${Math.round(ship.hackatimeHours * 10) / 10}h tracked since then is new.`;
  return `This is a new ship of a project that was already approved. ${earlier}h was counted on earlier ships.${fresh} The maker confirmed significant progress since the last ship: approve only the new work, and reject it if there is none.`;
}
