import type { ReactNode } from 'react';
import type { AwardBadgeId } from '@/lib/profile/awardBadges';

const badgeLogos: Record<AwardBadgeId, { field: string; edge: string; art: ReactNode }> = {
  flake: {
    field: '#cde8f7',
    edge: '#0b0c0c',
    art: (
      <g stroke="#0b0c0c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 7v18M8.5 11.5l15 9M23.5 11.5l-15 9" />
        <path d="M13.5 8.5L16 11l2.5-2.5M13.5 23.5L16 21l2.5 2.5" />
        <path d="M8.5 14.5l2.8-1M8.5 17.5l2.8 1M23.5 14.5l-2.8-1M23.5 17.5l-2.8 1" />
      </g>
    )
  },
  attache: {
    field: '#006b3f',
    edge: '#d9f5e5',
    art: (
      <g fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round">
        <rect x="7.5" y="11.5" width="17" height="12" rx="1.5" />
        <path d="M12.5 11.5v-2a1.5 1.5 0 011.5-1.5h4a1.5 1.5 0 011.5 1.5v2" />
        <path d="M7.5 16.5h17" />
        <path d="M14.5 16.5h3" />
      </g>
    )
  },
  envoy: {
    field: '#b3261e',
    edge: '#ffd8d2',
    art: (
      <g fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round">
        <path d="M7 15l18-6-6 16-4-7z" />
        <path d="M15 18l4-6" />
      </g>
    )
  },
  consul: {
    field: '#1f3a8a',
    edge: '#d6e2ff',
    art: (
      <g fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round">
        <path d="M9 10h14M11 13h10M12 13v8M16 13v8M20 13v8M10 23h12M8 26h16" />
      </g>
    )
  },
  ambassador: {
    field: '#6a2c91',
    edge: '#efdcff',
    art: (
      <g fill="#ffffff">
        <path d="M8 21.5h16l1.5-10-5 3.5L16 8l-4.5 7-5-3.5z" />
        <path d="M9 23.5h14v2H9z" />
      </g>
    )
  }
};

export default function BadgeLogo({
  id,
  className
}: {
  id: AwardBadgeId;
  className?: string;
}) {
  const logo = badgeLogos[id];
  return (
    <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" className={className}>
      <circle cx="16" cy="16" r="14.5" fill={logo.field} stroke={logo.edge} strokeWidth="1.5" />
      {logo.art}
    </svg>
  );
}
