export type JournalIntent = { projectId: string; at: number };

const listeners = new Set<(intent: JournalIntent) => void>();

export function requestProjectJournal(projectId: string): void {
  const intent = { projectId, at: Date.now() };
  for (const listener of listeners) listener(intent);
}

export function onProjectJournalRequest(
  listener: (intent: JournalIntent) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
