"use client";

import {
  AlignLeftIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  HeadingIcon,
  ImageIcon,
  MinusIcon,
  MousePointerClickIcon,
  PlusIcon,
  TextQuoteIcon,
  Trash2Icon,
} from "lucide-react";
import type { ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_BLOCKS,
  emptyBlock,
  type BuilderBlock,
  type BuilderButton,
} from "@/lib/slack-blocks";

const addable: Array<{
  kind: BuilderBlock["kind"];
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { kind: "header", label: "Header", icon: HeadingIcon },
  { kind: "section", label: "Text", icon: AlignLeftIcon },
  { kind: "divider", label: "Divider", icon: MinusIcon },
  { kind: "context", label: "Context", icon: TextQuoteIcon },
  { kind: "image", label: "Image", icon: ImageIcon },
  { kind: "actions", label: "Buttons", icon: MousePointerClickIcon },
];

const blockTitles: Record<BuilderBlock["kind"], string> = {
  header: "Header",
  section: "Text",
  divider: "Divider",
  context: "Context",
  image: "Image",
  actions: "Buttons",
};

export default function BlockComposer({
  blocks,
  onChange,
}: {
  blocks: BuilderBlock[];
  onChange: (blocks: BuilderBlock[]) => void;
}) {
  function replace(index: number, next: BuilderBlock) {
    onChange(blocks.map((block, position) => (position === index ? next : block)));
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    const [block] = next.splice(index, 1);
    if (!block) return;
    next.splice(target, 0, block);
    onChange(next);
  }

  function remove(index: number) {
    onChange(blocks.filter((_, position) => position !== index));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {addable.map(({ kind, label, icon: Icon }) => (
          <Button
            key={kind}
            type="button"
            size="sm"
            variant="outline"
            disabled={blocks.length >= MAX_BLOCKS}
            onClick={() => onChange([...blocks, emptyBlock(kind)])}
          >
            <Icon className="size-4" />
            {label}
          </Button>
        ))}
      </div>

      {blocks.map((block, index) => (
        <div key={index} className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {blockTitles[block.kind]}
            </span>
            <span className="flex items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Move block up"
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUpIcon className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Move block down"
                disabled={index === blocks.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDownIcon className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Remove block"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => remove(index)}
              >
                <Trash2Icon className="size-4" />
              </Button>
            </span>
          </div>

          {block.kind === "header" && (
            <Input
              value={block.text}
              maxLength={150}
              placeholder="A short headline"
              onChange={(event) => replace(index, { ...block, text: event.target.value })}
            />
          )}

          {block.kind === "section" && (
            <Textarea
              value={block.text}
              rows={4}
              placeholder="Slack mrkdwn: *bold*, _italic_, <https://…|link>"
              onChange={(event) => replace(index, { ...block, text: event.target.value })}
            />
          )}

          {block.kind === "context" && (
            <Input
              value={block.text}
              placeholder="Small print under the message"
              onChange={(event) => replace(index, { ...block, text: event.target.value })}
            />
          )}

          {block.kind === "divider" && (
            <p className="text-sm text-muted-foreground">A horizontal rule.</p>
          )}

          {block.kind === "image" && (
            <div className="grid gap-2">
              <div className="space-y-1.5">
                <Label>Image URL</Label>
                <Input
                  value={block.imageUrl}
                  placeholder="https://…"
                  onChange={(event) =>
                    replace(index, { ...block, imageUrl: event.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Alt text</Label>
                <Input
                  value={block.altText}
                  placeholder="Describe the image for screen readers"
                  onChange={(event) =>
                    replace(index, { ...block, altText: event.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Title (optional)</Label>
                <Input
                  value={block.title ?? ""}
                  onChange={(event) =>
                    replace(index, { ...block, title: event.target.value })
                  }
                />
              </div>
            </div>
          )}

          {block.kind === "actions" && (
            <div className="space-y-3">
              {block.buttons.map((button, buttonIndex) => (
                <div key={buttonIndex} className="grid gap-2 rounded-md bg-muted/40 p-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      value={button.label}
                      placeholder="Button label"
                      onChange={(event) =>
                        replace(index, {
                          ...block,
                          buttons: updateButton(block.buttons, buttonIndex, {
                            label: event.target.value,
                          }),
                        })
                      }
                    />
                    <Input
                      value={button.url}
                      placeholder="https://…"
                      onChange={(event) =>
                        replace(index, {
                          ...block,
                          buttons: updateButton(block.buttons, buttonIndex, {
                            url: event.target.value,
                          }),
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-1">
                      {(["default", "primary", "danger"] as const).map((style) => (
                        <Button
                          key={style}
                          type="button"
                          size="sm"
                          variant={button.style === style ? "secondary" : "ghost"}
                          onClick={() =>
                            replace(index, {
                              ...block,
                              buttons: updateButton(block.buttons, buttonIndex, {
                                style,
                              }),
                            })
                          }
                        >
                          {style}
                        </Button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Remove button"
                      disabled={block.buttons.length === 1}
                      onClick={() =>
                        replace(index, {
                          ...block,
                          buttons: block.buttons.filter((_, i) => i !== buttonIndex),
                        })
                      }
                    >
                      <Trash2Icon className="size-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={block.buttons.length >= 10}
                onClick={() =>
                  replace(index, {
                    ...block,
                    buttons: [
                      ...block.buttons,
                      { label: "", url: "", style: "default" },
                    ],
                  })
                }
              >
                <PlusIcon className="size-4" />
                Add button
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function updateButton(
  buttons: BuilderButton[],
  index: number,
  patch: Partial<BuilderButton>,
): BuilderButton[] {
  return buttons.map((button, position) =>
    position === index ? { ...button, ...patch } : button,
  );
}
