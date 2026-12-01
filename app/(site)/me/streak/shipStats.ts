export type ShipRow = {
  id: string;
  status: string;
  projectId: string | null;
  ariApprovedHours: number | null;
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
  const approvedById = new Map<string, ShipRow>();
  for (const row of shipped) {
    if (row.status === "ACCEPTED") approvedById.set(row.id, row);
  }
  const approved = [...approvedById.values()];
  const hours = approved.reduce(
    (sum, row) => sum + (row.ariApprovedHours ?? row.hackatimeHours ?? 0),
    0,
  );
  const projectKeys = new Set(
    shipped.map((row) => row.projectId ?? `loose-${row.id}`),
  );
  return {
    hours: Math.round(hours * 10) / 10,
    projects: projectKeys.size,
    approved: approved.length,
    stamps: approved.reduce((sum, row) => sum + (row.creditsAwarded ?? 0), 0),
  };
}
