import BadgeMark, { type BadgeLook } from '@/app/components/badges/BadgeMark';

export default function AwardBadges({ badges }: { badges: BadgeLook[] }) {
  return badges.map((badge) => (
    <li key={badge.id} className="flex">
      <BadgeMark badge={badge} />
    </li>
  ));
}
