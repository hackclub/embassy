'use client';

import Link from 'next/link';
import { useState } from 'react';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import BadgeLogo, { badgeLogos } from '@/app/components/badges/BadgeLogo';
import MedalShadow from '@/app/components/badges/MedalShadow';
import { awardBadgeNames, type AwardBadgeId } from '@/lib/profile/awardBadges';
import { medalRule, type MedalToGo } from '@/lib/profile/medalLines';
import type { PublicProfile } from '@/lib/profile/publicProfile';

type Medal = PublicProfile['badges'][number] & { locked: boolean; left: string | null };

const pictureClass = 'h-25 w-auto max-w-20 object-contain';

function MedalArt({ medal, real }: { medal: Medal; real: boolean }) {
	if (medal.locked) return <MedalShadow src={badgeLogos[medal.id]} real={real} />;
	if (!medal.pictureUrl) return <BadgeLogo id={medal.id} className={pictureClass} />;
	// eslint-disable-next-line @next/next/no-img-element
	return <img src={medal.pictureUrl} alt="" className={pictureClass} />;
}

function MedalLine({ medal }: { medal: Medal }) {
	if (medal.left) return medal.left;
	return (
		<>
			<span className="mr-1.5 font-pixel-hackers text-lg leading-none">
				{awardBadgeNames[medal.id]}
			</span>
			{medalRule(medal.id)}
			{medal.credit ? `, made by ${medal.credit}` : ''}
		</>
	);
}

export default function MedalCase({
	badges,
	medalsToGo = []
}: {
	badges: PublicProfile['badges'];
	medalsToGo?: MedalToGo[];
}) {
	const [pressed, setPressed] = useState<AwardBadgeId | null>(null);
	const [pointed, setPointed] = useState<AwardBadgeId | null>(null);
	const medals: Medal[] = [
		...badges.map((badge) => ({ ...badge, locked: false, left: null })),
		...medalsToGo.map((medal) => ({ ...medal, locked: true, pictureUrl: null, credit: null }))
	];
	const next = medals.find(({ left }) => left);
	const active = pointed ?? pressed;
	const told = medals.find(({ id }) => id === active) ?? next ?? medals[0];
	if (!told) return null;

	return (
		<section
			aria-label="Medals"
			className="flex flex-col gap-1.5 @min-[60rem]:col-start-2 @min-[60rem]:row-span-3 @min-[60rem]:row-start-2 @min-[60rem]:-mt-3 @min-[60rem]:items-end"
		>
			<ul role="list" className="flex flex-wrap gap-x-1 gap-y-2 sm:gap-x-2">
				{medals.map((medal) => (
					<li key={medal.id} className="flex">
						<button
							type="button"
							aria-pressed={pressed === medal.id}
							aria-label={`${awardBadgeNames[medal.id]} medal${medal.locked ? ', not yet' : ''}. ${medal.left ?? medalRule(medal.id)}`}
							onClick={() => setPressed(pressed === medal.id ? null : medal.id)}
							onPointerEnter={(event) => {
								if (event.pointerType === 'mouse') setPointed(medal.id);
							}}
							onPointerLeave={() => setPointed(null)}
							onFocus={(event) => {
								if (event.currentTarget.matches(':focus-visible')) setPointed(medal.id);
							}}
							onBlur={() => setPointed(null)}
							className={`cursor-pointer ${slickFocusClass}`}
						>
							<MedalArt medal={medal} real={active === medal.id} />
						</button>
					</li>
				))}
			</ul>
			<Link
				href="/docs/medals"
				prefetch={false}
				className={`text-sm hover:opacity-70 @min-[60rem]:text-right ${slickFocusClass}`}
			>
				<MedalLine medal={told} />
				<span className="sr-only">. How medals work</span>
				<span aria-hidden="true">&nbsp;&#8594;</span>
			</Link>
		</section>
	);
}
