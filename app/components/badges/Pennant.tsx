import type { AwardBadgeId } from '@/lib/profile/awardBadges';

// the whole look of a badge without a picture: swap this file to change it
const colours: Record<AwardBadgeId | 'ship', string> = {
  ship: 'bg-[#d9d9de] text-[#0b0c0c] dark:bg-[#55555e] dark:text-white',
  flake: 'bg-[#cde8f7] text-[#0b0c0c]',
  attache: 'bg-[#006b3f] text-white',
  envoy: 'bg-[#b3261e] text-white',
  consul: 'bg-[#1f3a8a] text-white',
  ambassador: 'bg-[#6a2c91] text-white'
};

// the clip path would cut a border off, so the edge is a shadow around the clipped shape
const darkEdge =
  'dark:[filter:drop-shadow(1px_0_0_rgb(255_255_255/0.45))_drop-shadow(-1px_0_0_rgb(255_255_255/0.45))_drop-shadow(0_1px_0_rgb(255_255_255/0.45))_drop-shadow(0_-1px_0_rgb(255_255_255/0.45))]';
const edged = new Set<AwardBadgeId | 'ship'>(['consul', 'ambassador']);

export default function Pennant({
  colour,
  label
}: {
  colour: AwardBadgeId | 'ship';
  label: string;
}) {
  return (
    <span className={`inline-block ${edged.has(colour) ? darkEdge : ''}`}>
      <span
        className={`block py-1 pr-4 pl-2.5 text-xs font-bold whitespace-nowrap [clip-path:polygon(0_0,100%_0,calc(100%_-_8px)_50%,100%_100%,0_100%)] ${colours[colour]}`}
      >
        {label}
      </span>
    </span>
  );
}
