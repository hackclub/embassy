"use client";

import { useState } from "react";
import { markdownFor, uploadImageFile, type UploadPrefix } from "./uploadImage";

export function useImagePaste(
  insert: (markdown: string) => void,
  prefix: UploadPrefix = "journals",
) {
  const [pasting, setPasting] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);

  async function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (files.length === 0) return;
    e.preventDefault();
    setPasteError(null);
    setPasting(true);
    try {
      const snippets: string[] = [];
      for (const file of files) {
        const url = await uploadImageFile(file, prefix);
        snippets.push(markdownFor(url, file.name));
      }
      insert(snippets.join("\n"));
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setPasting(false);
    }
  }

  return { onPaste, pasting, pasteError };
}
