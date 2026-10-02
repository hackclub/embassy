"use client";

import { useId, useRef, useState } from "react";
import { MAX_IMAGE_BYTES, uploadImageFile } from "@/app/(site)/me/uploadImage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Single-image variant of the maker-facing ImageUpload, which is multi-image
// and uses /me pixel tokens.
export default function ConsoleImageUpload({
  name,
  prefix = "shop",
  label = "Image",
  hint = "PNG, JPEG, WebP, GIF or AVIF up to 5 MB.",
  defaultValue = "",
}: {
  name: string;
  prefix?: "thumbnails" | "journals" | "shop";
  label?: string;
  hint?: string;
  defaultValue?: string;
}) {
  const urlId = useId();
  const fileId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(defaultValue);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uploadFile(file: File) {
    setError(null);
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Image is too large (maximum 5 MB).");
      return;
    }
    setUploading(true);
    try {
      setUrl(await uploadImageFile(file, prefix));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Try again.");
    } finally {
      setUploading(false);
      // Reset so re-picking the same file still fires a change event.
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={urlId}>{label}</Label>

      <div className="flex flex-wrap items-start gap-3">
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url || "/placeholder.svg"}
            alt=""
            className="size-20 rounded-md border bg-muted object-cover"
          />
        </div>

        <div className="min-w-48 flex-1 space-y-2">
          <Input
            id={urlId}
            name={name}
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
          />
          <input
            ref={fileRef}
            id={fileId}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            disabled={uploading}
            aria-label={`Upload ${label.toLowerCase()}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
            }}
            className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium"
          />
          <p className="text-xs text-muted-foreground">{hint}</p>
          {uploading && (
            <p className="text-xs font-medium text-muted-foreground">
              Uploading…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
          {url && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setUrl("")}
            >
              Clear
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}