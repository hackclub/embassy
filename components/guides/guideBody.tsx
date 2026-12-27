import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { markdownParts } from './markdownParts';

export default function GuideBody({ markdown }: { markdown: string }) {
	return (
		<div className="text-[15px] text-govuk-black dark:text-white/90">
			<ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownParts}>
				{markdown}
			</ReactMarkdown>
		</div>
	);
}
