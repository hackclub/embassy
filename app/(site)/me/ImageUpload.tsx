"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MAX_IMAGE_BYTES, uploadImageFile } from "./uploadImage";

export default function ImageUpload({
  prefix,
  value,
  onChange,
  max = 4,
  label = "Images",
  hint,
  description,
  descriptionClass,
  fieldClass,
  labelClass = "font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-black",
}: {
  prefix: "thumbnails" | "journals";
  value: string[];
  onChange: (urls: string[]) => void;
  max?: number;
  label?: string;
  hint?: string;
  description?: string;
  descriptionClass?: string;
  fieldClass?: string;
  labelClass?: string;
}) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // an upload finishes later, after pictures may have been removed
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  async function uploadFile(file: File) {
    setError(null);
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Image is too large (maximum 5 MB).");
      return;
    }
    setUploading(true);
    try {
      const publicUrl = await uploadImageFile(file, prefix);
      onChange([...latest.current, publicUrl].slice(0, max));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const full = value.length >= max;
  const describedBy =
    [
      description ? `${inputId}-hint` : null,
      error ? `${inputId}-error` : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div>
      <label htmlFor={inputId} className={labelClass}>
        {label}
        {!description && (
          <>
            {" "}
            <span className="font-normal normal-case tracking-normal text-govuk-text-muted">
              ({value.length}/{max}{hint ? ` · ${hint}` : ""})
            </span>
          </>
        )}
      </label>
      {description && (
        <p id={`${inputId}-hint`} className={descriptionClass}>
          {description}
        </p>
      )}

      {value.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2" role="list">
          {value.map((url, imageIndex) => (
            <li key={url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={`Uploaded preview ${imageIndex + 1} of ${value.length}`}
                className="h-20 w-20 border border-govuk-grey-2 object-cover"
              />
              <button
                type="button"
                onClick={() => onChange(value.filter((u) => u !== url))}
                aria-label={`Remove image ${imageIndex + 1} of ${value.length}`}
                className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center border-2 border-govuk-black bg-govuk-black font-inconsolata text-xs font-bold text-govuk-white after:absolute after:-inset-2 after:content-['']"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      {!full && (
        <>
          <input
            ref={fileRef}
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            disabled={uploading}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
            }}
            className={
              fieldClass ??
              "h-9 w-full rounded-lg border border-govuk-grey-2 bg-white px-2 text-sm text-govuk-black file:mr-3 file:rounded file:border-0 file:bg-govuk-grey-1 dark:file:bg-[#2f2f2f] file:px-2 file:py-1 file:text-sm file:font-bold file:text-govuk-black focus-visible:border-govuk-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
            }
          />
          {uploading && (
            <p
              role="status"
              className="mt-1 font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-text-muted"
            >
              Uploading…
            </p>
          )}
        </>
      )}
      {error && (
        <p
          role="alert"
          id={`${inputId}-error`}
          className="mt-1 text-sm font-semibold text-govuk-red"
        >
          {error}
        </p>
      )}
    </div>
  );
}
