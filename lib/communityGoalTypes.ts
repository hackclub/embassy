// what the admin form sends for a goal that is not about a shop item
export const noGoalItem = 'none';

export type GoalState = 'upcoming' | 'running' | 'reached' | 'missed' | 'canceled';

export type GoalSummary = {
	id: string;
	title: string;
	itemId: string | null;
	itemName: string | null;
	itemImageUrl: string | null;
	itemIsActive: boolean;
	targetHours: number;
	targetShippedHours: number | null;
	locksItem: boolean;
	// utc days as YYYY-MM-DD, both inclusive
	startsOn: string;
	endsOn: string;
	state: GoalState;
	totalSeconds: number;
	shippedSeconds: number;
};

export type MakerGoal = GoalSummary & {
	viewerSeconds: number;
	viewerShippedSeconds: number;
};

export type AdminGoal = GoalSummary & { createdByName: string };
