import type { Metadata } from 'next';
import { docGroups, docs } from '@/lib/docs';
import { DocCard } from './DocPicture';

export const metadata: Metadata = {
	title: 'Docs · Hack Club Embassy',
	description: 'How Embassy works: shipping, tracking time, journals, stamps and getting help.'
};

export default function DocsPage() {
	return (
		<>
			<h1 className="mb-8 font-pixel-hackers text-4xl leading-none font-normal sm:text-5xl">
				how Embassy works
			</h1>
			{docGroups.map((name) => (
				<section key={name} aria-labelledby={name.replaceAll(' ', '-')} className="mb-10">
					<h2
						id={name.replaceAll(' ', '-')}
						className="mb-3 font-pixel-hackers text-2xl leading-none font-normal"
					>
						{name}
					</h2>
					<ul role="list" className="grid list-none grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3">
						{docs
							.filter((doc) => doc.group === name)
							.map((doc) => (
								<li key={doc.slug} className="flex">
									<DocCard href={`/docs/${doc.slug}`} title={doc.title} picture={doc.picture} />
								</li>
							))}
					</ul>
				</section>
			))}
		</>
	);
}
