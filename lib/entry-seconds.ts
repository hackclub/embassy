type EntryTime = {
  unrecordedSeconds?: number | null;
  lapses?: readonly { durationSeconds: number }[] | null;
};

export function entrySeconds(entry: EntryTime): number {
  const clips = (entry.lapses ?? []).reduce(
    (sum, clip) => sum + Math.max(0, clip.durationSeconds),
    0,
  );
  return clips + Math.max(0, entry.unrecordedSeconds ?? 0);
}

export function journalSeconds(entries: readonly EntryTime[]): number {
  return entries.reduce((sum, entry) => sum + entrySeconds(entry), 0);
}

export function lapsePayload(entry: EntryTime) {
  return {
    lapse: (entry.lapses ?? []).map((clip) => {
      const named = clip as { lapseTimelapseId?: string; name?: string };
      return {
        id: named.lapseTimelapseId ?? "",
        seconds: clip.durationSeconds,
        name: named.name ?? "",
      };
    }),
    unrecorded_seconds: Math.max(0, entry.unrecordedSeconds ?? 0),
  };
}
