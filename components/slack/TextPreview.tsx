import SlackEmojiText from "@/components/slack/SlackEmojiText";
import { parseTextSegments } from "@/lib/slack-text";

export default function TextPreview({
  text,
  className,
  emptyLabel,
}: {
  text: string;
  className?: string;
  emptyLabel?: string;
}) {
  const segments = parseTextSegments(text);
  if (segments.length === 0) {
    return emptyLabel ? (
      <p className="text-muted-foreground">{emptyLabel}</p>
    ) : null;
  }

  return (
    <div className={className}>
      <div className="space-y-2">
        {segments.map((segment, index) =>
          segment.kind === "list" ? (
            <ul key={index} className="list-disc space-y-1 pl-5">
              {segment.items.map((item, itemIndex) => (
                <li key={itemIndex} className="whitespace-pre-line">
                  <SlackEmojiText text={item} />
                </li>
              ))}
            </ul>
          ) : (
            <p key={index} className="whitespace-pre-line">
              <SlackEmojiText text={segment.text} />
            </p>
          ),
        )}
      </div>
    </div>
  );
}
