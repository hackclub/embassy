"use client";

import { useRef, useState } from "react";
import { markdownFor, uploadImageFile } from "./uploadImage";

export default function InlineImageButton({
  onInsert,
  ghost = false,
}: {
  onInsert: (markdown: string) => void;
  ghost?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    setUploading(true);
    try {
      const url = await uploadImageFile(file, "journals");
      onInsert(markdownFor(url, file.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />
      <button
        type="button"
        disabled={uploading}
        onClick={() => fileRef.current?.click()}
        className={
          ghost
            ? /* Only LogComposer passes ghost, and it sits on .jrnl-sheet, which
               is cream #fffbf1. The void-side ink at 50% composited to exactly
               1.00:1 there, so the label was invisible. */
              "font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-govuk-text-muted underline underline-offset-4 hover:text-govuk-black disabled:opacity-50"
            : /* The default variant is used inside the dark .pix-card journal
               rows, where lilac clears 11:1, so it keeps the pixel language. */
              "font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-pix-lilac underline underline-offset-4 hover:text-pix-yellow disabled:opacity-50"
        }
      >
        {uploading ? "uploading…" : "+ image"}
      </button>
      {error && (
        <span role="alert" className="text-xs font-semibold text-pix-magenta">
          {error}
        </span>
      )}
    </span>
  );
}
