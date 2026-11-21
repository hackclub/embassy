import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import GuideBody from '@/components/guides/guideBody';
import { findGuide, guides, readGuideBody } from '@/lib/guides';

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

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
	const { slug } = await params;
	const guide = findGuide(slug);
	const body = readGuideBody(slug);
	if (!guide || !body) notFound();

	const index = guides.findIndex((entry) => entry.slug === guide.slug);
	const next = guides[(index + 1) % guides.length];

	return (
		<article className="relative z-10 mx-auto w-full max-w-3xl px-6 py-12">
			<Link
				href="/guides"
				className="font-inconsolata text-xs font-bold tracking-widest text-govuk-grey-4 uppercase no-underline hover:text-govuk-black"
			>
				← All guides
			</Link>

			<header className="mt-4 mb-6 border-b border-govuk-border pb-4">
				<h1 className="font-pixel-hackers noselect text-3xl leading-[0.95] text-govuk-black sm:text-4xl">
					{guide.title}
				</h1>
				<p className="mt-3 text-govuk-grey-4">{guide.description}</p>
				<p className="font-inconsolata mt-2 text-xs text-govuk-grey-4">
					About {guide.minutes} minutes
				</p>
			</header>

			<GuideBody markdown={body} />

			<footer className="mt-12 border-t border-govuk-border pt-4 text-sm text-govuk-grey-4">
				<p>
					{guide.credit} Adapted for Embassyt from the{' '}
					<a
						href="https://guides.horizons.hackclub.com"
						target="_blank"
						rel="noopener noreferrer"
						className="text-govuk-blue underline underline-offset-2"
					>
						Horizons Guides
					</a>{' '}
					by Hack Club.
				</p>
				{next && next.slug !== guide.slug ? (
					<p className="mt-2">
						Next:{' '}
						<Link
							href={`/guides/${next.slug}`}
							className="font-bold text-govuk-blue underline underline-offset-2"
						>
							{next.title}
						</Link>
					</p>
				) : null}
			</footer>
		</article>
	);
}
