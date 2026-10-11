export const PROJECT_TRACKS = ["software", "hardware"] as const;

export type ProjectTrack = (typeof PROJECT_TRACKS)[number];

export function normalizeProjectTrack(value: unknown): ProjectTrack {
  return value === "hardware" ? "hardware" : "software";
}

export function projectTrackIsHardware(track: unknown): boolean {
  return normalizeProjectTrack(track) === "hardware";
}
