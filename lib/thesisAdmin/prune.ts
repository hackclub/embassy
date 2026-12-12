import logger from "@/lib/logger";

const pruneIntervalMs = 60_000;
const lastPruned = new Map<string, number>();

export function pruneOccasionally(
  name: string,
  run: () => Promise<unknown>,
  now = Date.now(),
): void {
  const last = lastPruned.get(name) ?? 0;
  if (now - last < pruneIntervalMs) return;
  lastPruned.set(name, now);
  run().catch((error: unknown) => {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error), name },
      "thesis_admin_prune_failed",
    );
  });
}

export function resetPruneForTests(): void {
  lastPruned.clear();
}
