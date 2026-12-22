import BadgeMark, { popClass, type BadgeLook } from '@/app/components/badges/BadgeMark';
import { awardBadgeNames, shownAwardBadgeLimit } from '@/lib/profile/awardBadges';

export default function AwardBadges({ badges }: { badges: BadgeLook[] }) {
  const rest = badges.slice(shownAwardBadgeLimit).map((badge) => awardBadgeNames[badge.id]);
  return (
    <>
      {badges.slice(0, shownAwardBadgeLimit).map((badge) => (
        <li key={badge.id} className="flex">
          <BadgeMark badge={badge} />
        </li>
      ))}
      {rest.length > 0 ? (
        <li className="flex">
          <span
            tabIndex={0}
            role="img"
            aria-label={`${rest.length} more: ${rest.join(', ')}`}
            className="group relative text-sm font-bold text-govuk-text-muted focus-visible:outline-3 focus-visible:outline-govuk-blue"
          >
            +{rest.length}
            <span aria-hidden="true" className={popClass}>
              {rest.join(', ')}
            </span>
          </span>
        </li>
      ) : null}
    </>
  );
}
