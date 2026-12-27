import type { AwardBadgeId } from '@/lib/profile/awardBadges';

export const badgeLogos: Record<AwardBadgeId, string> = {
  flake: '/badges/flake.png',
  attache: '/badges/attache.png',
  envoy: '/badges/envoy.png',
  consul: '/badges/consul.png',
  ambassador: '/badges/ambassador.png',
  claude: '/badges/claude.png'
};

export default function BadgeLogo({
  id,
  className
}: {
  id: AwardBadgeId;
  className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={badgeLogos[id]}
      alt=""
      width={250}
      height={500}
      className={`${className ?? ''} [image-rendering:pixelated]`}
    />
  );
}
