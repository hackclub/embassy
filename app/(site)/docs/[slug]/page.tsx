import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { docsAround, findDoc } from '@/lib/docs';
import { DocTop } from '../DocPicture';
import DocVideo from '../DocVideo';
import look from '../docs.module.css';

const quietLinkClass =
	'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[7px] bg-black/[0.06] px-3.5 text-base focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-current dark:bg-white/10';

export async function generateMetadata({
	params
}: {
	params: Promise<{ slug: string }>;
}): Promise<Metadata> {
	const { slug } = await params;
	const doc = findDoc(slug);
	if (!doc) return { title: 'Page not found · Hack Club Embassy' };
	return { title: `${doc.title} · Embassy Docs`, description: doc.description };
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
	const { slug } = await params;
	const doc = findDoc(slug);
	if (!doc) notFound();
	const { default: Body } = await import(`@/content/docs/${doc.slug}.mdx`);

	const { before, after } = docsAround(slug);

	return (
		<article className="max-w-[44rem]">
			{doc.video ? <DocVideo {...doc.video} /> : <DocTop picture={doc.picture} />}
			<h1 className="mt-8 font-pixel-hackers text-4xl leading-none font-normal sm:text-5xl">
				{doc.title}
			</h1>
			<p className="mt-3 text-lg text-govuk-text-muted">{doc.description}</p>
			{doc.credits ? (
				<p className="mt-2 text-sm text-govuk-text-muted">
					From{' '}
					{doc.credits.map((credit, index) => (
						<span key={credit.name}>
							{index === 0 ? '' : index === doc.credits!.length - 1 ? ' and ' : ', '}
							<a
								href={credit.href}
								target="_blank"
								rel="noopener noreferrer"
								className="text-govuk-black no-underline dark:text-white"
							>
								{credit.name}
							</a>
						</span>
					))}
					, changed a little for Embassy.
				</p>
			) : null}

			<div className={`${look.text} mt-10 text-[17px]`}>
				<Body />
			</div>

			<nav aria-label="More docs" className="mt-14 flex flex-wrap justify-between gap-2">
				{before ? (
					<Link href={`/docs/${before.slug}`} className={quietLinkClass}>
						← {before.title}
					</Link>
				) : (
					<span />
				)}
				{after ? (
					<Link href={`/docs/${after.slug}`} className={quietLinkClass}>
						{after.title} →
					</Link>
				) : (
					<Link href="/guides" className={quietLinkClass}>
						guides →
					</Link>
				)}
			</nav>
		</article>
	);
}
