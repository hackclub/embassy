import type { Metadata } from 'next';
import Link from 'next/link';
import { guides } from '@/lib/guides';

export const metadata: Metadata = {
	title: 'Guides · Hack Club Embassy',
	description:
		'Short guides for starting, building and shipping a project to Embassy: git, READMEs, websites, Flask, Godot, GameMaker, hardware and the review.'
};

export default function GuidesPage() {
	return (
		<div className="relative z-10 mx-auto w-full max-w-3xl px-6 py-12">
			<header className="mb-8">
				<p className="font-inconsolata text-xs font-bold tracking-widest text-govuk-grey-4 uppercase">
					Hack Club Embassy
				</p>
				<h1 className="font-pixel-hackers noselect mt-2 text-4xl leading-[0.9] text-govuk-black sm:text-5xl">
					Guides
				</h1>
				<p className="mt-4 max-w-2xl text-govuk-grey-4">
					Everything between &ldquo;I have an idea&rdquo; and &ldquo;a card arrived in the
					post&rdquo;. Read the first one before you start and the last one before you submit.
				</p>
			</header>

			<ol className="grid gap-3 sm:grid-cols-2">
				{guides.map((guide) => (
					<li key={guide.slug}>
						<Link
							href={`/guides/${guide.slug}`}
							className="group flex h-full flex-col rounded-lg border border-govuk-border bg-govuk-white p-4 no-underline transition-colors hover:border-govuk-black"
						>
							<span className="flex items-baseline justify-between gap-2">
								<span className="font-bold text-govuk-black group-hover:underline group-hover:underline-offset-2">
									{guide.title}
								</span>
								<span className="font-inconsolata text-xs text-govuk-grey-4">
									{guide.minutes} min
								</span>
							</span>
							<span className="mt-1 text-sm text-govuk-grey-4">{guide.description}</span>
						</Link>
					</li>
				))}
			</ol>

			<section className="mt-12 rounded-lg border border-govuk-border bg-govuk-grey-1 p-4 text-sm text-govuk-grey-4">
				<h2 className="font-bold text-govuk-black">Credits</h2>
				<p className="mt-2">
					These pages are written for Embassyt. Their topics and structure are inspired by the{' '}
					<a
						href="https://guides.horizons.hackclub.com"
						target="_blank"
						rel="noopener noreferrer"
						className="text-govuk-blue underline underline-offset-2"
					>
						Horizons Guides
					</a>{' '}
					by Hack Club (
					<a
						href="https://github.com/vivithequeen/horizons-guides"
						target="_blank"
						rel="noopener noreferrer"
						className="text-govuk-blue underline underline-offset-2"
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
