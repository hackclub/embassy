import { awardBadgeNames, type AwardBadgeId } from '@/lib/profile/awardBadges';
import BadgeLogo from './BadgeLogo';

export type BadgeLook = { id: AwardBadgeId; pictureUrl: string | null; credit: string | null };

const holderClass =
  'group relative flex focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue';
// opens upwards: the profile header clips what hangs below it
const popClass =
  'pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden -translate-x-1/2 flex-col items-center gap-1 rounded-lg bg-govuk-black px-3 py-2 text-xs font-bold whitespace-nowrap text-white shadow-lg group-hover:flex group-focus:flex dark:bg-[#34343a] dark:ring-1 dark:ring-white/25';

export default function BadgeMark({ badge }: { badge: BadgeLook }) {
  const name = awardBadgeNames[badge.id];
  const credit = badge.credit ? `made by ${badge.credit}` : null;
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={credit ? `${name} badge, ${credit}` : `${name} badge`}
      className={holderClass}
    >
      {badge.pictureUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={badge.pictureUrl} alt="" className="h-12.5 w-auto max-w-20 object-contain" />
      ) : (
        <BadgeLogo id={badge.id} className="h-12.5 w-auto max-w-20" />
      )}
      <span aria-hidden="true" className={popClass}>
        {badge.pictureUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={badge.pictureUrl}
            alt=""
            className="h-25 w-auto max-w-40 object-contain [image-rendering:pixelated]"
          />
        ) : (
          <BadgeLogo id={badge.id} className="h-25 w-auto max-w-40" />
        )}
        {name}
        {credit ? <span className="font-normal">{credit}</span> : null}
      </span>
    </span>
  );
}
