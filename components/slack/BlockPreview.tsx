"use client";

import SlackEmojiText from "@/components/slack/SlackEmojiText";
import type { BuilderBlock } from "@/lib/slack-blocks";

export default function BlockPreview({ blocks }: { blocks: BuilderBlock[] }) {
  if (blocks.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        Add a block to see the Slack preview.
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-white p-4 text-[13px] leading-5 text-[#1d1c1d]">
      <div className="mb-3 flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded bg-[#4a154b] text-xs font-bold text-white">
          E
        </span>
        <span className="font-semibold">Embassy</span>
        <span className="rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground">
          APP
        </span>
      </div>
      <div className="space-y-3">
        {blocks.map((block, index) => (
          <div key={index}>
            {block.kind === "header" && (
              <p className="text-base font-bold">
                {block.text ? (
                  <SlackEmojiText text={block.text} />
                ) : (
                  "Header text"
                )}
              </p>
            )}
            {block.kind === "section" && (
              <p className="whitespace-pre-line">
                {block.text ? (
                  <SlackEmojiText text={block.text} />
                ) : (
                  "Section text"
                )}
              </p>
            )}
            {block.kind === "divider" && <hr className="border-[#dddddd]" />}
            {block.kind === "context" && (
              <p className="whitespace-pre-line text-xs text-[#616061]">
                {block.text ? (
                  <SlackEmojiText text={block.text} />
                ) : (
                  "Context text"
                )}
              </p>
            )}
            {block.kind === "image" && (
              <div className="space-y-1">
                {block.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={block.imageUrl}
                    alt={block.altText}
                    className="max-h-64 w-full rounded object-cover"
                  />
                ) : (
                  <div className="grid h-32 place-items-center rounded bg-muted text-xs text-muted-foreground">
                    Image URL
                  </div>
                )}
                {block.title?.trim() && (
                  <p className="text-xs font-medium">
                    <SlackEmojiText text={block.title} />
                  </p>
                )}
              </div>
            )}
            {block.kind === "actions" && (
              <div className="flex flex-wrap gap-2">
                {block.buttons.map((button, buttonIndex) => (
                  <span
                    key={buttonIndex}
                    className={
                      button.style === "primary"
                        ? "rounded border border-[#007a5a] bg-[#007a5a] px-3 py-1 text-xs font-medium text-white"
                        : button.style === "danger"
                          ? "rounded border border-[#e01e5a] bg-[#e01e5a] px-3 py-1 text-xs font-medium text-white"
                          : "rounded border bg-white px-3 py-1 text-xs font-medium"
                    }
                  >
                    {button.label ? (
                      <SlackEmojiText text={button.label} />
                    ) : (
                      "Button"
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
