import BadgeLogo from '@/app/components/badges/BadgeLogo';
import { awardBadgeIds, awardBadgeNames } from '@/lib/profile/awardBadges';
import look from './docs.module.css';

export default function Medals() {
	return (
		<ul className={look.medals}>
			{awardBadgeIds.map((id) => (
				<li key={id}>
					<BadgeLogo id={id} className="h-28 w-auto" />
					<span className="font-pixel-hackers text-xl leading-none">{awardBadgeNames[id]}</span>
				</li>
			))}
		</ul>
	);
}
