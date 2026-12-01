import type { AriCollaborator, AriReview } from "@hackclub/ari";

export type TeammateIdentity = {
  email: string | null;
  slackId: string | null;
};

export function findCollaborator(
  collaborators: readonly AriCollaborator[] | undefined,
  teammate: TeammateIdentity,
): AriCollaborator | null {
  if (!collaborators?.length) return null;
  const email = teammate.email?.trim().toLowerCase();
  const byEmail = email
    ? collaborators.find(
        (collaborator) => collaborator.email.trim().toLowerCase() === email,
      )
    : undefined;
  if (byEmail) return byEmail;
  if (!teammate.slackId) return null;
  return (
    collaborators.find(
      (collaborator) => collaborator.slack_id === teammate.slackId,
    ) ?? null
  );
}

// the maker's hours must never pay a teammate, so a teammate with no collaborator
// entry gets a review with no hours at all
export function teammateReview(
  review: AriReview,
  collaborator: AriCollaborator | null,
): AriReview {
  const shared: AriReview & {
    approved_seconds?: number;
    seconds_breakdown?: unknown;
  } = {
    ...review,
  };
  delete shared.approved_hours;
  delete shared.approved_minutes;
  delete shared.minutes_breakdown;
  delete shared.approved_seconds;
  delete shared.seconds_breakdown;
  if (!collaborator) return shared;
  return {
    ...shared,
    note_to_maker: collaborator.note_to_maker?.trim() || review.note_to_maker,
    ...(collaborator.approved_hours != null
      ? { approved_hours: collaborator.approved_hours }
      : {}),
    ...(collaborator.approved_minutes != null
      ? { approved_minutes: collaborator.approved_minutes }
      : {}),
    ...(collaborator.minutes_breakdown
      ? { minutes_breakdown: collaborator.minutes_breakdown }
      : {}),
  };
}
