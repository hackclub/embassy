"use client";

import { useId, useState } from "react";
import { removeZineAction } from "@/app/actions/projectZine";
import { uploadImageFile } from "./uploadImage";

const acceptedTypes = "image/png,image/jpeg,image/webp,image/gif,image/avif";

export default function ZineDrop({
  url,
  projectId,
  editable,
  onChange,
  onRemoved,
}: {
  url: string | null;
  projectId: string;
  editable: boolean;
  onChange: (url: string | null) => void;
  onRemoved: () => void;
}) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setError(null);
    setRemoving(true);
    try {
      const result = await removeZineAction(projectId);
      if (result.error) setError(result.error);
      else onRemoved();
    } catch {
      setError("Couldn't remove the zine. Try again.");
    } finally {
      setRemoving(false);
    }
  }

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      onChange(await uploadImageFile(file, "zines"));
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

  if (!editable && !url) return null;

  const boxClass =
    "relative block aspect-[3/4] w-full overflow-hidden rounded-2xl border-2 border-dashed border-black/15 dark:border-white/15";

  const image = url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt="Zine cover"
      decoding="async"
      className="h-full w-full object-cover"
    />
  ) : null;

  if (!editable) return <div className={boxClass}>{image}</div>;

  return (
    <div>
      <label
        htmlFor={inputId}
        className={`${boxClass} group cursor-pointer font-polysans text-govuk-text-muted transition-colors hover:border-black/30 hover:bg-white/50 hover:text-govuk-black focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-govuk-blue dark:hover:border-white/30 dark:hover:bg-white/[0.04] dark:hover:text-white ${dragging ? "border-black/30 bg-white/50 dark:border-white/30 dark:bg-white/[0.04]" : ""}`}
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
          className={`absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-sm transition-opacity ${url ? "bg-black/45 text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100" : ""} ${uploading ? "opacity-100!" : ""}`}
        >
          <span className="font-medium">
            {uploading
              ? "Uploading…"
              : url
                ? "Change cover"
                : "Add a zine cover"}
          </span>
          {!url && !uploading && (
            <span className="text-xs">optional · click or drop an image</span>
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
      {url && (
        <button
          type="button"
          onClick={() => void remove()}
          disabled={removing || uploading}
          className="mt-3 text-sm font-semibold text-govuk-red underline disabled:opacity-60"
        >
          {removing ? "Removing…" : "Remove zine"}
        </button>
      )}
      {error && (
        <p role="alert" className="pt-3 text-sm font-semibold text-govuk-red">
          {error}
        </p>
      )}
    </div>
  );
}
