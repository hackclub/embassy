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
            ? "font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-govuk-text-muted underline underline-offset-4 hover:text-govuk-black disabled:opacity-50"
            : "font-inconsolata text-[0.65rem] font-bold uppercase tracking-[0.12em] text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover disabled:opacity-50"
        }
      >
        {uploading ? "uploading…" : "+ image"}
      </button>
      {error && (
        <span role="alert" className="text-xs font-semibold text-govuk-red">
          {error}
        </span>
      )}
    </span>
  );
}