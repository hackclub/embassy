const listeners = new Set<() => void>();

export function notifyShipDemoTorn(): void {
  for (const listener of listeners) listener();
}

export function onShipDemoTorn(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
