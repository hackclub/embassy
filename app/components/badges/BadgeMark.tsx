import { awardBadgeNames, type AwardBadgeId } from '@/lib/profile/awardBadges';
import Pennant from './Pennant';

export type BadgeLook = { id: AwardBadgeId; pictureUrl: string | null; credit: string | null };

const holderClass =
  'group relative flex focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue';
// opens upwards: the profile header clips what hangs below it
export const popClass =
  'pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden -translate-x-1/2 flex-col items-center gap-1 rounded-lg bg-govuk-black px-3 py-2 text-xs font-bold whitespace-nowrap text-white group-hover:flex group-focus:flex';

export default function BadgeMark({ badge }: { badge: BadgeLook }) {
  const name = awardBadgeNames[badge.id];
  if (!badge.pictureUrl) return <Pennant colour={badge.id} label={name} />;
  const credit = badge.credit ? `made by ${badge.credit}` : null;
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={credit ? `${name} badge, ${credit}` : `${name} badge`}
      className={holderClass}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={badge.pictureUrl} alt="" className="size-8 object-contain" />
      <span aria-hidden="true" className={popClass}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={badge.pictureUrl} alt="" className="size-24 object-contain" />
        {name}
        {credit ? <span className="font-normal">{credit}</span> : null}
      </span>
    </span>
  );
}
