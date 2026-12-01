export function formatQueueTimestamp(date: Date): string {
	return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function oldestQueueHours(oldestCreatedAt: Date | null, now: Date): number {
	if (!oldestCreatedAt) return 0;
	const diffMs = now.getTime() - oldestCreatedAt.getTime();
	return Math.max(0, Math.floor(diffMs / 3_600_000));
}
