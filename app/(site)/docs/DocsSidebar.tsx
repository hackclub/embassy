'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import social from '../../u/[username]/socialButton.module.css';
import { slickFocusClass } from '../me/cardFinish';
import look from './docs.module.css';

type Group = { name: string; pages: { slug: string; title: string }[] };

function Pages({ groups, current }: { groups: Group[]; current: string }) {
	return groups.map((group) => (
		<div key={group.name} className="mb-7 last:mb-0">
			<h2 className="mb-2 px-3 font-pixel-hackers text-xl leading-none font-normal">
				{group.name}
			</h2>
			<ul role="list" className="list-none">
				{group.pages.map(({ slug, title }) => {
					const here = current === `/docs/${slug}`;
					return (
						<li key={slug}>
							<Link
								href={`/docs/${slug}`}
								aria-current={here ? 'page' : undefined}
								className={
									here
										? `${social.control} ${look.here}`
										: `${slickFocusClass} flex min-h-9 items-center rounded-[7px] px-3 text-sm text-govuk-text-muted no-underline transition-colors hover:bg-black/[0.05] hover:text-govuk-black dark:hover:bg-white/[0.08]`
								}
							>
								{title}
							</Link>
						</li>
					);
				})}
			</ul>
		</div>
	));
}

export default function DocsSidebar({ groups }: { groups: Group[] }) {
	const current = usePathname();
	const menuRef = useRef<HTMLDetailsElement>(null);

	useEffect(() => {
		if (menuRef.current) menuRef.current.open = false;
	}, [current]);

	const title = (
		<Link
			href="/docs"
			className={`${slickFocusClass} px-3 font-pixel-hackers text-4xl leading-none no-underline`}
		>
			Docs
		</Link>
	);

	return (
		<>
			<nav aria-label="Docs" className="hidden lg:sticky lg:top-12 lg:block lg:self-start">
				{title}
				<div className="mt-8">
					<Pages groups={groups} current={current} />
				</div>
			</nav>
			<nav aria-label="Docs" className="mb-6 lg:hidden">
				<details ref={menuRef} className="group">
					<summary
						className={`${slickFocusClass} flex min-h-11 cursor-pointer list-none items-center justify-between rounded-[7px] bg-black/[0.06] px-4 dark:bg-white/10 [&::-webkit-details-marker]:hidden`}
					>
						<span className="font-pixel-hackers text-2xl leading-none">Docs</span>
						<span aria-hidden="true" className={look.menuMark} />
					</summary>
					<div className="mt-2 rounded-2xl border border-edge bg-panel px-2 py-5">
						<Pages groups={groups} current={current} />
					</div>
				</details>
			</nav>
		</>
	);
}
