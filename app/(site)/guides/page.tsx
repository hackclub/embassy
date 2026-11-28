import type { Metadata } from 'next';
import Link from 'next/link';
import { findGuide, guides, type Guide } from '@/lib/guides';
import { ClockIcon, slickPanelClass, slickPillClass } from '../me/cardFinish';

export const metadata: Metadata = {
	title: 'Guides · Hack Club Embassy',
	description:
		'Short guides for starting, building and shipping a project to Embassy: git, READMEs, websites, Flask, Godot, GameMaker, hardware and the review.'
};

const cardHover =
	'transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.08)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:hover:shadow-[0_8px_24px_rgba(0,0,0,0.5)]';

function stepLabel(order: number): string {
	return String(order).padStart(2, '0');
}

function Minutes({ minutes }: { minutes: number }) {
	return (
		<span className={`${slickPillClass} inline-flex shrink-0 items-center gap-1.5 tabular-nums`}>
			<ClockIcon />
			{minutes} min
		</span>
	);
}

function GuideCard({ guide }: { guide: Guide }) {
	return (
		<Link
			href={`/guides/${guide.slug}`}
			className={`${slickPanelClass} ${cardHover} group flex h-full flex-col gap-3 p-5 no-underline`}
		>
			<span className="flex items-center justify-between gap-2">
				<span className="font-inconsolata text-sm text-govuk-text-muted tabular-nums">
					{stepLabel(guide.order)}
				</span>
				<Minutes minutes={guide.minutes} />
			</span>
			<span className="text-base leading-snug font-semibold">{guide.title}</span>
			<span className="text-sm leading-6 text-govuk-text-muted">{guide.description}</span>
			<span className="mt-auto pt-1 text-sm font-medium opacity-60 transition-opacity group-hover:opacity-100">
				read →
			</span>
		</Link>
	);
}

export default function GuidesPage() {
	const [firstGuide, ...restGuides] = guides;
	const submitGuide = findGuide('shipping');

	return (
		<div className="relative z-10 mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
			<header className="mb-8">
				<span className={`${slickPillClass} inline-block`}>Hack Club Embassy</span>
				<h1 className="font-pixel-hackers noselect mt-4 text-4xl leading-[0.9] text-govuk-black sm:text-5xl">
					Guides
				</h1>
				<p className="mt-4 max-w-2xl font-polysans text-govuk-text-muted">
					Everything between &ldquo;I have an idea&rdquo; and &ldquo;a card arrived in the
					post&rdquo;. Read the first one before you start and{' '}
					{submitGuide ? (
						<Link
							href={`/guides/${submitGuide.slug}`}
							className="text-govuk-black underline underline-offset-4 dark:text-white"
						>
							{submitGuide.title.toLowerCase()}
						</Link>
					) : (
						'the last one'
					)}{' '}
					before you submit.
				</p>
			</header>

			{firstGuide && (
				<Link
					href={`/guides/${firstGuide.slug}`}
					className={`${slickPanelClass} ${cardHover} group mb-4 flex flex-col gap-4 p-6 no-underline sm:flex-row sm:items-center sm:gap-8 sm:p-8`}
				>
					<span className="font-pixel-hackers noselect text-6xl leading-none text-govuk-black/15 dark:text-white/15">
						{stepLabel(firstGuide.order)}
					</span>
					<span className="flex min-w-0 flex-1 flex-col gap-2">
						<span className="flex flex-wrap items-center gap-2">
							<span className="rounded-lg bg-govuk-green/15 px-2.5 py-1 text-xs font-medium text-govuk-green dark:bg-govuk-green/25 dark:text-[#7fd3a3]">
								start here
							</span>
							<Minutes minutes={firstGuide.minutes} />
						</span>
						<span className="text-xl leading-tight font-semibold">{firstGuide.title}</span>
						<span className="text-sm leading-6 text-govuk-text-muted">
							{firstGuide.description}
						</span>
					</span>
					<span className="text-sm font-medium opacity-60 transition-opacity group-hover:opacity-100">
						read →
					</span>
				</Link>
			)}

			<ol role="list" className="grid list-none gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{restGuides.map((guide) => (
					<li key={guide.slug}>
						<GuideCard guide={guide} />
					</li>
				))}
			</ol>

			<section className={`${slickPanelClass} mt-12 p-5 text-sm leading-6 text-govuk-text-muted`}>
				<h2 className="font-semibold text-govuk-black dark:text-white">Credits</h2>
				<p className="mt-2">
					These pages are written for Embassy. Their topics and structure are inspired by the{' '}
					<a
						href="https://guides.horizons.hackclub.com"
						target="_blank"
						rel="noopener noreferrer"
						className="text-govuk-black underline underline-offset-4 dark:text-white"
					>
						Horizons Guides
					</a>{' '}
					by Hack Club (
					<a
						href="https://github.com/vivithequeen/horizons-guides"
						target="_blank"
						rel="noopener noreferrer"
						className="text-govuk-black underline underline-offset-4 dark:text-white"
					>
						source
					</a>
					), which collect guides written by Phthallo, Estella Gu, Rishabh Agarwal, JakeOJeff,
					Mustafa, Violet and acon for earlier Hack Club programs. Each page here credits the
					original guide it was adapted from; the wording is our own.
				</p>
			</section>
		</div>
	);
}
