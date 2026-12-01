import type { StatusTone } from '@/components/console/status-pill';

export type ReviewStageInput = {
	status: string;
	ariDecision: string | null;
	unifiedAirtableRecordId: string | null;
	unifiedError: string | null;
};

export function reviewStage(row: ReviewStageInput): { tone: StatusTone; label: string } {
	if (row.status === 'SUBMITTED') return { tone: 'warning', label: 'Needs review' };
	if (row.status === 'ACCEPTED') {
		if (row.unifiedAirtableRecordId) return { tone: 'success', label: 'Approved, in Unified' };
		return row.unifiedError
			? { tone: 'danger', label: 'Approved, Unified failed' }
			: { tone: 'info', label: 'Approved, not in Unified' };
	}
	if (row.status === 'REJECTED') {
		return row.ariDecision === 'changes'
			? { tone: 'info', label: 'Changes requested' }
			: { tone: 'danger', label: 'Rejected' };
	}
	return { tone: 'neutral', label: row.status };
}
