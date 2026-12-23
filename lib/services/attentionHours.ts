import type { AttentionFinding } from '@/lib/services/admin-attention-panel';

export const projectToolsHref = '/admin/projectTools';

export type WaitingHours = { count: number; since: string | null };

export type HoursChecks = { heldShips: WaitingHours; unclearJournals: WaitingHours };

function day(since: string | null): string {
	return since ? since.slice(0, 10) : 'an unknown date';
}

export function heldForHoursCheck({ count, since }: WaitingHours): AttentionFinding | null {
	if (count === 0) return null;
	return {
		id: 'held-for-hours-check',
		severity: 'urgent',
		count,
		label: `Held for an hours check (${count} ${count === 1 ? 'ship' : 'ships'})`,
		detail: `Approved in review, but not paid until an admin decides. The oldest has waited since ${day(since)}. Decide it in Embassy under Admin, Project tools.`,
		href: projectToolsHref,
		linkLabel: 'Open project tools',
		since
	};
}

export function blockedByUnclearJournal({ count, since }: WaitingHours): AttentionFinding | null {
	if (count === 0) return null;
	return {
		id: 'unclear-journal-entries',
		severity: 'urgent',
		count,
		label: `Can't ship until an organizer has looked at their old journal entries (${count} ${count === 1 ? 'project' : 'projects'})`,
		detail: `Those entries may already be counted on an earlier ship, so a new ship is refused and shows up nowhere else. The oldest entry is from ${day(since)}. See who it is in Embassy under Admin, Project tools.`,
		href: projectToolsHref,
		linkLabel: 'Open project tools',
		since
	};
}
