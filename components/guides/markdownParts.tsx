import { Children, isValidElement, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import { guidePictureSize } from '@/lib/guidePictureSize';
import { headingId } from '@/lib/guides';

function safeHref(href: string | undefined): string | null {
	if (!href) return null;
	if ((href.startsWith('/') && !href.startsWith('//')) || href.startsWith('#')) return href;
	try {
		const parsed = new URL(href);
		return ['https:', 'http:', 'mailto:'].includes(parsed.protocol) ? parsed.toString() : null;
	} catch {
		return null;
	}
}

export function textOf(children: ReactNode): string {
	return Children.toArray(children)
		.map((child) => {
			if (typeof child === 'string' || typeof child === 'number') return String(child);
			if (isValidElement<{ children?: ReactNode }>(child)) return textOf(child.props.children);
			return '';
		})
		.join('');
}

function MarkdownLink({ href, children }: { href: string | undefined; children: ReactNode }) {
	const safe = safeHref(href);
	if (!safe) return <span>{children}</span>;
	const external = !safe.startsWith('/') && !safe.startsWith('#');
	return (
		<a
			href={safe}
			target={external ? '_blank' : undefined}
			rel={external ? 'noopener noreferrer' : undefined}
			className="font-medium text-govuk-blue underline decoration-govuk-blue/30 decoration-2 underline-offset-[3px] transition-colors hover:decoration-govuk-blue dark:text-[#8fb8ff] dark:decoration-[#8fb8ff]/30 dark:hover:decoration-[#8fb8ff]"
		>
			{children}
		</a>
	);
}

const subtleBorder = 'border-black/10 dark:border-white/10';
const subtleFill = 'bg-black/[0.03] dark:bg-white/[0.04]';

function GuidePicture({ src, alt }: { src: string; alt: string }) {
	const size = guidePictureSize(src);
	return (
		<a
			href={src}
			target="_blank"
			rel="noopener noreferrer"
			aria-label={`Open the picture full size${alt ? `: ${alt}` : ''}`}
			className="my-5 block w-fit max-w-full cursor-zoom-in rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
		>
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={src}
				alt={alt}
				width={size?.width}
				height={size?.height}
				loading="lazy"
				decoding="async"
				className={`h-auto max-w-full rounded-xl border ${subtleBorder}`}
			/>
		</a>
	);
}

export const markdownParts: Components = {
	h1: ({ children }) => (
		<h2 className="mt-10 mb-3 text-2xl font-semibold tracking-tight first:mt-0">
			{children}
		</h2>
	),
	h2: ({ children }) => (
		<h2
			id={headingId(textOf(children))}
			className="mt-10 mb-3 scroll-mt-28 text-xl font-semibold tracking-tight first:mt-0"
		>
			{children}
		</h2>
	),
	h3: ({ children }) => <h3 className="mt-7 mb-2 text-base font-semibold">{children}</h3>,
	p: ({ children }) => <p className="my-3 leading-7">{children}</p>,
	ul: ({ children }) => (
		<ul className="my-3 list-disc space-y-1.5 pl-6 leading-7 marker:text-black/30 dark:marker:text-white/30">
			{children}
		</ul>
	),
	ol: ({ children }) => (
		<ol className="my-3 list-decimal space-y-1.5 pl-6 leading-7 marker:text-black/40 dark:marker:text-white/40">
			{children}
		</ol>
	),
	li: ({ children }) => <li className="pl-1">{children}</li>,
	a: ({ href, children }) => <MarkdownLink href={href}>{children}</MarkdownLink>,
	strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
	blockquote: ({ children }) => (
		<blockquote className="my-5 rounded-xl border-l-4 border-govuk-green bg-govuk-green/[0.06] px-4 py-1 dark:bg-govuk-green/[0.12]">
			{children}
		</blockquote>
	),
	hr: () => <hr className={`my-10 ${subtleBorder}`} />,
	code: ({ children, className }) => {
		const block = typeof className === 'string' && className.startsWith('language-');
		if (!block) {
			return (
				<code
					className={`rounded-md ${subtleFill} px-1.5 py-0.5 font-inconsolata text-[0.92em]`}
				>
					{children}
				</code>
			);
		}
		return <code className={className}>{children}</code>;
	},
	pre: ({ children }) => (
		<pre
			className={`my-5 overflow-x-auto rounded-xl border ${subtleBorder} ${subtleFill} p-4 font-inconsolata text-sm leading-relaxed`}
		>
			{children}
		</pre>
	),
	table: ({ children }) => (
		<div className={`my-5 overflow-x-auto rounded-xl border ${subtleBorder}`}>
			<table className="w-full border-collapse text-sm">{children}</table>
		</div>
	),
	th: ({ children }) => (
		<th
			className={`border-b ${subtleBorder} ${subtleFill} px-3 py-2 text-left font-semibold`}
		>
			{children}
		</th>
	),
	td: ({ children }) => (
		<td className={`border-b ${subtleBorder} px-3 py-2 align-top`}>{children}</td>
	),
	img: ({ src, alt }) =>
		typeof src === 'string' && safeHref(src) ? (
			<GuidePicture src={src} alt={alt ?? ''} />
		) : null
};
