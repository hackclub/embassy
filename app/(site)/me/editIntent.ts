export type EditIntent = { projectId: string; at: number };

const listeners = new Set<(intent: EditIntent) => void>();

export function requestProjectEdit(projectId: string): void {
  const intent = { projectId, at: Date.now() };
  for (const listener of listeners) listener(intent);
}

export function onProjectEditRequest(
  listener: (intent: EditIntent) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}