import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import GuideBody from '@/components/guides/guideBody';
import { findGuide, guideHeadings, guides, readGuideBody, type Guide } from '@/lib/guides';
import { ClockIcon, slickPanelClass, slickPillClass } from '../../me/cardFinish';

export async function generateMetadata({
	params
}: {
	params: Promise<{ slug: string }>;
}): Promise<Metadata> {
	const { slug } = await params;
	const guide = findGuide(slug);
	if (!guide) return { title: 'Guide not found · Hack Club Embassy' };
	return {
		title: `${guide.title} · Embassy Guides`,
		description: guide.description
	};
}

const cardHover =
	'transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.08)] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:hover:shadow-[0_8px_24px_rgba(0,0,0,0.5)]';

function NeighbourCard({ guide, direction }: { guide: Guide; direction: 'previous' | 'next' }) {
	const isNext = direction === 'next';
	return (
		<Link
			href={`/guides/${guide.slug}`}
			className={`${slickPanelClass} ${cardHover} flex flex-col gap-1 p-5 no-underline ${
				isNext ? 'sm:col-start-2 sm:text-right' : ''
			}`}
		>
			<span className="text-xs font-medium text-govuk-text-muted">
				{isNext ? 'next →' : '← previous'}
			</span>
			<span className="font-semibold leading-snug">{guide.title}</span>
		</Link>
	);
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
	const { slug } = await params;
	const guide = findGuide(slug);
	const body = readGuideBody(slug);
	if (!guide || !body) notFound();

	const index = guides.findIndex((entry) => entry.slug === guide.slug);
	const previousGuide = index > 0 ? guides[index - 1] : undefined;
	const nextGuide = guides[index + 1];
	const headings = guideHeadings(body);

	return (
		<article className="relative z-10 mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
			<Link href="/guides" className={`${slickPillClass} inline-block no-underline`}>
				← all guides
			</Link>

			<header className="mt-6 mb-8 max-w-3xl">
				<div className="flex flex-wrap items-center gap-2 font-polysans">
					<span className={`${slickPillClass} tabular-nums`}>
						guide {index + 1} of {guides.length}
					</span>
					<span className={`${slickPillClass} inline-flex items-center gap-1.5 tabular-nums`}>
						<ClockIcon />
						{guide.minutes} min
					</span>
				</div>
				<h1 className="font-pixel-hackers noselect mt-4 text-3xl leading-[0.95] text-govuk-black sm:text-5xl">
					{guide.title}
				</h1>
				<p className="mt-4 font-polysans text-govuk-text-muted">{guide.description}</p>
			</header>

			<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px] lg:items-start">
				<div className="flex min-w-0 flex-col gap-6">
					<div className={`${slickPanelClass} p-6 sm:p-10`}>
						<GuideBody markdown={body} />
					</div>
					{(previousGuide || nextGuide) && (
						<nav aria-label="More guides" className="grid gap-4 sm:grid-cols-2">
							{previousGuide && <NeighbourCard guide={previousGuide} direction="previous" />}
							{nextGuide && <NeighbourCard guide={nextGuide} direction="next" />}
						</nav>
					)}
				</div>

				{headings.length > 1 && (
					<nav
						aria-label="On this page"
						className={`${slickPanelClass} hidden p-5 lg:sticky lg:top-6 lg:block`}
					>
						<p className="text-xs font-medium tracking-wide text-govuk-text-muted uppercase">
							on this page
						</p>
						<ol role="list" className="mt-3 flex list-none flex-col gap-1 text-sm">
							{headings.map((heading) => (
								<li key={heading.id}>
									<a
										href={`#${heading.id}`}
										className="-mx-2 block rounded-lg px-2 py-1 leading-snug text-govuk-text-muted no-underline transition-colors hover:bg-black/[0.05] hover:text-govuk-black dark:hover:bg-white/[0.07] dark:hover:text-white"
									>
										{heading.text}
									</a>
								</li>
							))}
						</ol>
					</nav>
				)}
			</div>

			<footer className="mt-8 max-w-3xl font-polysans text-sm leading-6 text-govuk-text-muted">
				<p>
					{guide.credit} Adapted for Embassy from the{' '}
					<a
						href="https://guides.horizons.hackclub.com"
						target="_blank"
						rel="noopener noreferrer"
						className="text-govuk-black underline underline-offset-4 dark:text-white"
					>
						Horizons Guides
					</a>{' '}
					by Hack Club.
				</p>
			</footer>
		</article>
	);
}
