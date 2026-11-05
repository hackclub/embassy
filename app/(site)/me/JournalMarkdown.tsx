import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function JournalMarkdown({
  content,
  hideImages = false,
}: {
  content: string;
  hideImages?: boolean;
}) {
  return (
    <div className="journal-markdown prose-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={hideImages ? { img: () => null } : undefined}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
