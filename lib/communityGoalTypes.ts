export type GoalState = 'upcoming' | 'running' | 'reached' | 'missed' | 'canceled';

export type GoalSummary = {
	id: string;
	title: string;
	itemId: string | null;
	itemName: string | null;
	itemImageUrl: string | null;
	itemIsActive: boolean;
	targetHours: number;
	// utc days as YYYY-MM-DD, both inclusive
	startsOn: string;
	endsOn: string;
	state: GoalState;
	totalSeconds: number;
};

export type MakerGoal = GoalSummary & { viewerSeconds: number };

export type AdminGoal = GoalSummary & { createdByName: string };
