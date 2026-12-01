import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function safeHref(href: string | undefined): string | null {
	if (!href) return null;
	try {
		const parsed = new URL(href);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
	} catch {
		return null;
	}
}

function OutboundLink({ href, children }: { href: string | undefined; children: React.ReactNode }) {
	const safe = safeHref(href);
	if (!safe) return <span>{children}</span>;
	return (
		<a
			href={safe}
			target="_blank"
			rel="noopener noreferrer nofollow"
			className="text-govuk-blue underline underline-offset-2 break-words"
		>
			{children}
		</a>
	);
}

export default function JournalMarkdown({ markdown }: { markdown: string }) {
	return (
		<div className="space-y-3 text-sm leading-relaxed break-words">
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				components={{
					h1: ({ children }) => <h3 className="pt-2 text-lg font-bold">{children}</h3>,
					h2: ({ children }) => <h4 className="pt-2 text-base font-bold">{children}</h4>,
					h3: ({ children }) => <h5 className="pt-1 font-semibold">{children}</h5>,
					ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
					ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
					a: ({ href, children }) => <OutboundLink href={href}>{children}</OutboundLink>,
					// a maker's image is opened on purpose, never fetched by the reviewer's browser on load
					img: ({ src, alt }) => (
						<OutboundLink href={typeof src === 'string' ? src : undefined}>
							[image: {alt || 'untitled'}]
						</OutboundLink>
					),
					code: ({ children }) => (
						<code className="rounded bg-govuk-grey-1 px-1 py-px font-mono text-xs">{children}</code>
					),
					pre: ({ children }) => (
						<pre className="overflow-x-auto rounded border border-govuk-border bg-govuk-grey-1 p-3 text-xs">
							{children}
						</pre>
					),
					blockquote: ({ children }) => (
						<blockquote className="border-l-4 border-govuk-border pl-3 text-muted-foreground">
							{children}
						</blockquote>
					),
					table: ({ children }) => (
						<div className="overflow-x-auto">
							<table className="w-full border-collapse text-left text-xs [&_td]:border [&_td]:border-govuk-border [&_td]:p-1.5 [&_th]:border [&_th]:border-govuk-border [&_th]:p-1.5">
								{children}
							</table>
						</div>
					)
				}}
			>
				{markdown}
			</ReactMarkdown>
		</div>
	);
}
