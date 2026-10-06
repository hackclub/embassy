export type EditIntent = { projectId: string; at: number };

const listeners = new Set<(intent: EditIntent) => void>();

// A tiny signal rather than lifted React state. The inbox lives in the /me header and
// the edit dialog lives inside each project card, so passing a callback down would
// mean threading it through the page, every card, and the card's internals. This keeps
// the two apart and costs one subscription per mounted card.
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