import {
	awardBadgeIds,
	awardBadgeNames,
	awardBadgeRules,
	badgePoints,
	badgeScore,
	type AwardBadgeId,
	type BadgeFacts
} from './awardBadges';

export function medalRule(id: AwardBadgeId): string {
	if (id === 'claude') return 'an approved project, 90% AI or more';
	const { points, standouts } = awardBadgeRules[id];
	if (points === 0) return 'first approved project';
	return standouts > 0
		? `${points} points and a standout project`
		: `${points} points from ships, hours and streaks`;
}

function whatIsLeft(id: Exclude<AwardBadgeId, 'claude'>, facts: BadgeFacts): string {
	const rule = awardBadgeRules[id];
	const needsProject = facts.projects === 0;
	const standouts = Math.max(0, rule.standouts - facts.standouts);
	// what is asked for by name brings its own points
	const coming =
		(needsProject ? badgePoints.project : 0) + standouts * badgePoints.standout;
	const hours = Math.ceil((rule.points - badgeScore(facts) - coming) / badgePoints.hour);
	const parts = [
		...(needsProject ? ['an approved project'] : []),
		...(standouts > 0 ? ['a standout project'] : []),
		...(hours > 0 ? [`${hours} ${hours === 1 ? 'hour' : 'hours'}`] : [])
	];
	const last = parts.pop() ?? '';
	const text = `${parts.length ? `${parts.join(', ')} and ` : ''}${last} to ${awardBadgeNames[id]}`;
	return text.charAt(0).toUpperCase() + text.slice(1);
}

export type MedalToGo = { id: AwardBadgeId; left: string | null };

// only ever for the maker themselves
export function medalsToGo(facts: BadgeFacts, held: readonly AwardBadgeId[]): MedalToGo[] {
	return awardBadgeIds
		.filter((id) => !held.includes(id))
		.map((id) => ({ id, left: id === 'claude' ? null : whatIsLeft(id, facts) }));
}
