export type JournalLapseData = {
  id: string;
  name: string;
  durationSeconds: number;
};

export type JournalEntryData = {
  id: string;
  title: string;
  content: string;
  entryDateLabel: string;
  isoDate: string;
  imageUrls: string[];
  unrecordedSeconds: number;
  entrySeconds: number;
  lapseSeconds: number;
  lapses: JournalLapseData[];
  editable: boolean;
  lockedReason: string | null;
};
