import type { ReactNode } from 'react';
import { textOf } from '@/components/guides/markdownParts';
import { sectionId } from '@/lib/docs';
import CopyLink from './CopyLink';
import look from './docs.module.css';

export function DocHeading({ children }: { children?: ReactNode }) {
	const title = textOf(children);
	const id = sectionId(title);
	return (
		<div id={id} className={`${look.linked} ${look.section}`}>
			<h2>{children}</h2>
			<CopyLink id={id} title={title} />
		</div>
	);
}

export function DocSubheading({ children }: { children?: ReactNode }) {
	const title = textOf(children);
	const id = sectionId(title);
	return (
		<div id={id} className={`${look.linked} mt-8 mb-1`}>
			<h3>{children}</h3>
			<CopyLink id={id} title={title} />
		</div>
	);
}

export function Do({ children }: { children: ReactNode }) {
	return <div className={`${look.marks} ${look.yes}`}>{children}</div>;
}

export function Dont({ children }: { children: ReactNode }) {
	return <div className={`${look.marks} ${look.no}`}>{children}</div>;
}

export function Pictures({ children }: { children: ReactNode }) {
	return <div className={look.pictures}>{children}</div>;
}

// reviewers link to these from their notes, so an id never changes once it is live
export function Reason({
	id,
	title,
	children
}: {
	id: string;
	title: string;
	children: ReactNode;
}) {
	return (
		<section id={id} className={look.reason}>
			<div className={look.linked}>
				<h3>{title}</h3>
				<CopyLink id={id} title={title} />
			</div>
			{children}
		</section>
	);
}
