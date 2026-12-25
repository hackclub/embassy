import type { PublicProfile } from '@/lib/profile/publicProfile';
import { accentSwatches } from './accentStyles';
import AwardBadges from './AwardBadges';

export default function ProfileTags({
  tags,
  badges
}: {
  tags: PublicProfile['tags'];
  badges: PublicProfile['badges'];
}) {
  if (badges.length === 0 && tags.length === 0) return null;
  return (
    <ul aria-label="Badges" className="flex flex-wrap items-center gap-2">
      <AwardBadges badges={badges} />
      {tags.map((tag) => (
        <li
          key={tag.name}
          className={`rounded-full px-2.5 py-1 text-xs font-bold break-all ${accentSwatches[tag.color]}`}
        >
          <span aria-hidden="true">★ </span>
          {tag.name}
        </li>
      ))}
    </ul>
  );
}
