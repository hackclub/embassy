export type ShipRow = {
  status: string;
  projectId: string | null;
  ariApprovedHours: number | null;
  journalHours: number | null;
  hackatimeHours: number | null;
  creditsAwarded: number | null;
};

export type ShipStats = {
  hours: number;
  projects: number;
  approved: number;
  stamps: number;
};

export function summariseShips(rows: ShipRow[]): ShipStats {
  const shipped = rows.filter(
    (row) => row.status !== "DRAFT" && row.status !== "REJECTED",
  );
  const approved = shipped.filter((row) => row.status === "ACCEPTED");
  // approved ships count reviewed hours; pending ones count what was claimed
  const hours = shipped.reduce(
    (sum, row) =>
      sum +
      (row.ariApprovedHours ?? row.journalHours ?? row.hackatimeHours ?? 0),
    0,
  );
  const projectKeys = new Set(
    shipped.map((row, rowIndex) => row.projectId ?? `loose-${rowIndex}`),
  );
  return {
    hours: Math.round(hours * 10) / 10,
    projects: projectKeys.size,
    approved: approved.length,
    stamps: approved.reduce((sum, row) => sum + (row.creditsAwarded ?? 0), 0),
  };
}
