"use client";

import { useState } from "react";
import JournalMarkdown from "./JournalMarkdown";
import JournalPastImages from "./JournalPastImages";
import { displayLogTitle, logDateLabel, previewLog } from "./logFormat";

export default function PastJournalEntry({
  entry,
}: {
  entry: {
    id: string;
    title: string;
    content: string;
    entryDate: string;
    imageUrls: string[];
  };
}) {
  const [expanded, setExpanded] = useState(false);
  const { title } = displayLogTitle(entry.title);
  const isoDate =
    entry.entryDate.length <= 10
      ? `${entry.entryDate}T12:00:00Z`
      : entry.entryDate;
  const { text, truncated } = previewLog(entry.content, 24);
  const bodyId = `journal-body-${entry.id}`;

  return (
    <li className="border-b border-govuk-grey-4 px-4 py-3 last:border-0">
      <p className="jrnl-meta-label">{logDateLabel(isoDate)}</p>
      <p className="mt-1 break-words font-inconsolata text-base font-bold text-govuk-black">
        {title}
      </p>
      <div
        id={bodyId}
        className="mt-1 break-words font-inconsolata text-[0.9375rem] leading-[1.75] text-govuk-black"
      >
        {expanded ? (
          <JournalMarkdown content={entry.content} hideImages />
        ) : (
          <p>
            {text}
            {truncated && "…"}
          </p>
        )}
      </div>
      {truncated && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
        >
          {expanded ? "show less" : "read more"}
        </button>
      )}
      <JournalPastImages content={entry.content} imageUrls={entry.imageUrls} />
    </li>
  );
}
