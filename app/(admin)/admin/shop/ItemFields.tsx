"use client";

import { useState } from "react";
import ConsoleImageUpload from "@/components/console/image-upload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ItemRow } from "./ShopAdminClient";

const DESCRIPTION_LIMIT = 300;

export default function ItemFields({
  item,
  idPrefix,
}: {
  item?: ItemRow;
  idPrefix: string;
}) {
  const [description, setDescription] = useState(item?.description ?? "");
  const descriptionHintId = `${idPrefix}-description-hint`;
  const descriptionCountId = `${idPrefix}-description-count`;
  const stockHintId = `${idPrefix}-stock-hint`;
  const maxPerUserHintId = `${idPrefix}-max-per-user-hint`;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          name="name"
          required
          maxLength={80}
          defaultValue={item?.name ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-price`}>Price (credits)</Label>
        <Input
          id={`${idPrefix}-price`}
          name="price"
          type="number"
          min="0"
          step="1"
          required
          defaultValue={item?.price ?? ""}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-category`}>Category</Label>
        <Input
          id={`${idPrefix}-category`}
          name="category"
          maxLength={40}
          placeholder="swag, tech, passport…"
          defaultValue={item?.category ?? ""}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
        <Label htmlFor={`${idPrefix}-description`}>Description</Label>
        <Textarea
          id={`${idPrefix}-description`}
          name="description"
          rows={3}
          maxLength={DESCRIPTION_LIMIT}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-describedby={`${descriptionHintId} ${descriptionCountId}`}
        />
        <p
          id={descriptionHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Optional. Makers read this on the shop page, so write it as prose.
        </p>
        <p id={descriptionCountId} className="text-xs text-muted-foreground">
          {description.length} of {DESCRIPTION_LIMIT} characters
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-stock`}>Stock</Label>
        <Input
          id={`${idPrefix}-stock`}
          name="stock"
          type="number"
          min="-1"
          step="1"
          aria-describedby={stockHintId}
          defaultValue={item?.stock ?? ""}
        />
        <p
          id={stockHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Leave empty or use -1 for unlimited.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-maxPerUser`}>Max per user</Label>
        <Input
          id={`${idPrefix}-maxPerUser`}
          name="maxPerUser"
          type="number"
          min="-1"
          step="1"
          aria-describedby={maxPerUserHintId}
          defaultValue={item?.maxPerUser ?? -1}
        />
        <p
          id={maxPerUserHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Leave empty or use -1 for unlimited.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-grantAmount`}>Grant amount ($)</Label>
        <Input
          id={`${idPrefix}-grantAmount`}
          name="grantAmountDollars"
          type="number"
          min="1"
          step="1"
          placeholder="e.g. 50"
          defaultValue={
            item?.grantAmountCents != null
              ? String(item.grantAmountCents / 100)
              : ""
          }
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Optional. Whole dollars funded when this item is a grant. Converted
          to cents for the card grant CSV.
        </p>
      </div>
      <label
        htmlFor={`${idPrefix}-isActive`}
        className="flex items-center gap-2 self-end text-sm font-medium"
      >
        <input
          id={`${idPrefix}-isActive`}
          type="checkbox"
          name="isActive"
          defaultChecked={item?.isActive ?? true}
          className="size-4 accent-govuk-black"
        />
        Active (visible in the shop)
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <ConsoleImageUpload
          name="imageUrl"
          prefix="shop"
          label="Image"
          defaultValue={item?.imageUrl ?? ""}
        />
      </div>
    </div>
  );
}
