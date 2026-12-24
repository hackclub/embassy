import Pennant from '@/app/components/badges/Pennant';
import type { PublicProfile } from '@/lib/profile/publicProfile';
import { accentSwatches } from './accentStyles';
import AwardBadges from './AwardBadges';

const tagClass = 'rounded-full px-2.5 py-1 text-xs font-medium break-all';

export default function ProfileTags({
  tags,
  badges
}: {
  tags: PublicProfile['tags'];
  badges: PublicProfile['badges'];
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      {badges.length > 0 || tags.awarded.length > 0 ? (
        <ul aria-label="Badges" className="flex flex-wrap items-center gap-2">
          <AwardBadges badges={badges} />
          {tags.awarded.map((tag) => (
            <li
              key={tag.name}
              className={`${tagClass} font-bold ${accentSwatches[tag.color]}`}
            >
              <span aria-hidden="true">★ </span>
              {tag.name}
            </li>
          ))}
        </ul>
      ) : null}
      <ul aria-label="Tags" className="flex flex-wrap items-center gap-2 sm:ml-auto">
        {tags.earned.map((label) => (
          <li key={label} className="flex">
            <Pennant colour="ship" label={label} />
          </li>
        ))}
        <li
          className={`${tagClass} border border-black/15 text-govuk-text-muted dark:border-white/15`}
        >
          {tags.fun}
        </li>
      </ul>
    </div>
  );
}
