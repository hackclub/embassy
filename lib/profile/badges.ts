export const shipMilestones = [1, 3, 5, 10, 25] as const;

export type ShipMilestone = (typeof shipMilestones)[number];

export function shipLabel(milestone: ShipMilestone): string {
  return milestone === 1 ? "First ship" : `${milestone} ships`;
}

export function milestoneFromLabel(label: string): ShipMilestone | null {
  return (
    shipMilestones.find((milestone) => shipLabel(milestone) === label) ?? null
  );
}

export function highestMilestone(shipped: number): ShipMilestone | null {
  return (
    [...shipMilestones].reverse().find((milestone) => shipped >= milestone) ??
    null
  );
}
