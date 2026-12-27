import type { ReactNode } from 'react';
import { docGroups, docs } from '@/lib/docs';
import PixelSilhouettes from '../me/skin/PixelSilhouettes';
import DocsSidebar from './DocsSidebar';

export default function DocsLayout({ children }: { children: ReactNode }) {
	const groups = docGroups.map((name) => ({
		name,
		pages: docs.filter((doc) => doc.group === name).map(({ slug, title }) => ({ slug, title }))
	}));
	return (
		// no overflow hidden: it would stop the sidebar from sticking
		<div className="relative isolate min-h-[calc(100svh-2rem)] bg-govuk-white font-polysans text-govuk-black">
			<PixelSilhouettes />
			<div className="relative z-10 mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12 lg:py-12">
				<DocsSidebar groups={groups} />
				<div className="min-w-0">{children}</div>
			</div>
		</div>
	);
}
