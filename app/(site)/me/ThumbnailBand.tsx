"use client";

import { useId, useState } from "react";
import { uploadImageFile } from "./uploadImage";

const acceptedTypes = "image/png,image/jpeg,image/webp,image/gif,image/avif";

export default function ThumbnailBand({
  url,
  editable,
  onChange,
}: {
  url: string | null;
  editable: boolean;
  onChange: (url: string | null) => void;
}) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      onChange(await uploadImageFile(file, "thumbnails"));
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Upload failed. Try again.",
      );
    } finally {
      setUploading(false);
    }
  }

  const bandClass = `${url ? "aspect-[16/6]" : "h-36"} relative block overflow-hidden border-b border-black/10 bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.04]`;

  const image = url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      decoding="async"
      className="h-full w-full object-cover"
    />
  ) : null;

  if (!editable) {
    return (
      <div className={bandClass}>
        {image ?? (
          <span className="flex h-full items-center justify-center text-sm text-govuk-text-muted">
            no screenshot
          </span>
        )}
      </div>
    );
  }

  return (
    <div>
      <label
        htmlFor={inputId}
        className={`${bandClass} group cursor-pointer focus-within:outline-3 focus-within:-outline-offset-3 focus-within:outline-govuk-blue ${dragging ? "bg-black/[0.08] dark:bg-white/[0.08]" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file && !uploading) void upload(file);
        }}
      >
        {image}
        <span
          className={`absolute inset-0 flex flex-col items-center justify-center gap-1 text-sm transition-opacity ${url ? "bg-black/45 text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" : "text-govuk-text-muted"} ${uploading ? "opacity-100!" : ""}`}
        >
          <span className="font-medium">
            {uploading
              ? "Uploading…"
              : url
                ? "Change screenshot"
                : "Add a screenshot"}
          </span>
          {!url && !uploading && (
            <span className="text-xs">
              click or drop an image · required to ship
            </span>
          )}
        </span>
        <input
          id={inputId}
          type="file"
          accept={acceptedTypes}
          disabled={uploading}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void upload(file);
          }}
        />
      </label>
      {error && (
        <p
          role="alert"
          className="px-5 pt-3 text-sm font-semibold text-govuk-red sm:px-7"
        >
          {error}
        </p>
      )}
    </div>
  );
}
