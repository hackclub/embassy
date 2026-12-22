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
    <ul aria-label="Tags" className="flex flex-wrap items-center gap-2">
      {tags.earned.map((label) => (
        <li key={label} className="flex">
          <Pennant colour="ship" label={label} />
        </li>
      ))}
      <AwardBadges badges={badges} />
      {tags.awarded.map((tag) => (
        <li
          key={`awarded ${tag.name}`}
          className={`${tagClass} font-bold ${accentSwatches[tag.color]}`}
        >
          <span aria-hidden="true">★ </span>
          {tag.name}
        </li>
      ))}
      <li className={`${tagClass} border border-black/15 text-govuk-text-muted dark:border-white/15`}>
        {tags.fun}
      </li>
    </ul>
  );
}
