"use client";

import SelectField from "@/components/console/select-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { HomeBannerToneValue } from "@/lib/services/homePage.service";

export type BannerRow = {
  id: string;
  title: string;
  body: string | null;
  tone: HomeBannerToneValue;
  linkUrl: string | null;
  linkLabel: string | null;
  isActive: boolean;
};

const toneOptions: { value: HomeBannerToneValue; label: string }[] = [
  { value: "INFO", label: "Info (blue)" },
  { value: "SUCCESS", label: "Success (green)" },
  { value: "WARNING", label: "Warning (yellow)" },
  { value: "ERROR", label: "Alert (red)" },
];

export default function BannerFields({
  banner,
  idPrefix,
}: {
  banner?: BannerRow;
  idPrefix: string;
}) {
  const linkHintId = `${idPrefix}-link-hint`;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-title`}>Title</Label>
        <Input
          id={`${idPrefix}-title`}
          name="title"
          required
          maxLength={80}
          defaultValue={banner?.title ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label>Tone</Label>
        <SelectField
          name="tone"
          aria-label="Tone"
          options={toneOptions}
          defaultValue={banner?.tone ?? "INFO"}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${idPrefix}-body`}>Message</Label>
        <Textarea
          id={`${idPrefix}-body`}
          name="body"
          rows={3}
          maxLength={300}
          defaultValue={banner?.body ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-link-url`}>Link</Label>
        <Input
          id={`${idPrefix}-link-url`}
          name="linkUrl"
          maxLength={500}
          placeholder="https://… or /me/shop"
          aria-describedby={linkHintId}
          defaultValue={banner?.linkUrl ?? ""}
        />
        <p id={linkHintId} className="text-xs text-muted-foreground">
          Optional. A full https:// address or a path on this site.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-link-label`}>Link label</Label>
        <Input
          id={`${idPrefix}-link-label`}
          name="linkLabel"
          maxLength={40}
          placeholder="Read more"
          defaultValue={banner?.linkLabel ?? ""}
        />
      </div>
      <label
        htmlFor={`${idPrefix}-is-active`}
        className="flex items-center gap-2 text-sm sm:col-span-2"
      >
        <input
          id={`${idPrefix}-is-active`}
          type="checkbox"
          name="isActive"
          defaultChecked={banner?.isActive ?? true}
          className="size-4 accent-govuk-black"
        />
        Active (shown on the home page)
      </label>
    </div>
  );
}
