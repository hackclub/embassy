import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function safeHref(href: string | undefined): string | null {
	if (!href) return null;
	if (href.startsWith('/')) return href;
	try {
		const parsed = new URL(href);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
	} catch {
		return null;
	}
}

function MarkdownLink({ href, children }: { href: string | undefined; children: React.ReactNode }) {
	const safe = safeHref(href);
	if (!safe) return <span>{children}</span>;
	const external = !safe.startsWith('/');
	return (
		<a
			href={safe}
			target={external ? '_blank' : undefined}
			rel={external ? 'noopener noreferrer' : undefined}
			className="text-govuk-blue underline underline-offset-2 decoration-1 hover:text-govuk-blue-hover"
		>
			{children}
		</a>
	);
}

export default function GuideBody({ markdown }: { markdown: string }) {
	return (
		<div className="text-govuk-black">
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				components={{
					h1: ({ children }) => (
						<h2 className="font-pixel-hackers noselect mt-8 mb-3 text-3xl leading-[0.95] first:mt-0">
							{children}
						</h2>
					),
					h2: ({ children }) => (
						<h2 className="mt-8 mb-2 text-xl font-bold first:mt-0">{children}</h2>
					),
					h3: ({ children }) => <h3 className="mt-6 mb-2 text-lg font-bold">{children}</h3>,
					p: ({ children }) => <p className="my-3 leading-relaxed">{children}</p>,
					ul: ({ children }) => (
						<ul className="my-3 list-disc space-y-1 pl-6 leading-relaxed">{children}</ul>
					),
					ol: ({ children }) => (
						<ol className="my-3 list-decimal space-y-1 pl-6 leading-relaxed">{children}</ol>
					),
					li: ({ children }) => <li className="pl-1">{children}</li>,
					a: ({ href, children }) => <MarkdownLink href={href}>{children}</MarkdownLink>,
					strong: ({ children }) => <strong className="font-bold">{children}</strong>,
					blockquote: ({ children }) => (
						<blockquote className="my-4 border-l-4 border-govuk-green pl-4 text-govuk-grey-4">
							{children}
						</blockquote>
					),
					hr: () => <hr className="my-8 border-govuk-border" />,
					code: ({ children, className }) => {
						const block = typeof className === 'string' && className.startsWith('language-');
						if (!block) {
							return (
								<code className="rounded bg-govuk-grey-1 px-1.5 py-0.5 font-inconsolata text-[0.9em]">
									{children}
								</code>
							);
						}
						return <code className={className}>{children}</code>;
					},
					pre: ({ children }) => (
						<pre className="my-4 overflow-x-auto rounded border border-govuk-border bg-govuk-grey-1 p-3 font-inconsolata text-sm leading-relaxed">
							{children}
						</pre>
					),
					table: ({ children }) => (
						<div className="my-4 overflow-x-auto">
							<table className="w-full border-collapse text-sm">{children}</table>
						</div>
					),
					th: ({ children }) => (
						<th className="border border-govuk-border bg-govuk-grey-1 px-3 py-2 text-left font-bold">
							{children}
						</th>
					),
					td: ({ children }) => (
						<td className="border border-govuk-border px-3 py-2 align-top">{children}</td>
					),
					img: ({ src, alt }) =>
						typeof src === 'string' && safeHref(src) ? (
							// eslint-disable-next-line @next/next/no-img-element
							<img
								src={src}
								alt={alt ?? ''}
								className="my-4 max-w-full rounded border border-govuk-border"
							/>
						) : null
				}}
			>
				{markdown}
			</ReactMarkdown>
		</div>
	);
}
