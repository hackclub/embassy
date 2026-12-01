"use client";

import { useState } from "react";
import ConsoleImageUpload from "@/components/console/image-upload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import CostFields from "./CostFields";
import type { ItemFieldErrors } from "./itemValidation";
import RegionalPricingFields from "./RegionalPricingFields";
import type { ItemRow } from "./ShopAdminClient";

const DESCRIPTION_LIMIT = 300;

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

export default function ItemFields({
  item,
  idPrefix,
  categories = [],
  errors = {},
}: {
  item?: ItemRow;
  idPrefix: string;
  categories?: string[];
  errors?: ItemFieldErrors;
}) {
  const [description, setDescription] = useState(item?.description ?? "");
  const descriptionHintId = `${idPrefix}-description-hint`;
  const descriptionCountId = `${idPrefix}-description-count`;
  const stockHintId = `${idPrefix}-stock-hint`;
  const maxPerUserHintId = `${idPrefix}-max-per-user-hint`;
  const categoryListId = `${idPrefix}-categories`;
  const categoryHintId = `${idPrefix}-category-hint`;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Name</Label>
        <Input
          id={`${idPrefix}-name`}
          name="name"
          required
          maxLength={80}
          aria-invalid={errors.name ? true : undefined}
          defaultValue={item?.name ?? ""}
        />
        <FieldError message={errors.name} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-price`}>Price (stamps)</Label>
        <Input
          id={`${idPrefix}-price`}
          name="price"
          type="number"
          min="0"
          step="1"
          required
          aria-invalid={errors.price ? true : undefined}
          defaultValue={item?.price ?? ""}
        />
        <FieldError message={errors.price} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-category`}>Category</Label>
        <Input
          id={`${idPrefix}-category`}
          name="category"
          maxLength={40}
          list={categoryListId}
          autoComplete="off"
          placeholder="swag, tech, passport…"
          aria-describedby={categoryHintId}
          defaultValue={item?.category ?? ""}
        />
        <datalist id={categoryListId}>
          {categories.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
        <p
          id={categoryHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Pick an existing one or type a new one. The category{" "}
          <code className="rounded bg-muted px-1">passport</code> is special:
          makers need a passport order before they can buy it.
        </p>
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
          aria-invalid={errors.stock ? true : undefined}
          defaultValue={item?.stock ?? ""}
        />
        <FieldError message={errors.stock} />
        <p
          id={stockHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Leave blank for unlimited.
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
          aria-invalid={errors.maxPerUser ? true : undefined}
          defaultValue={item && item.maxPerUser >= 0 ? item.maxPerUser : ""}
        />
        <FieldError message={errors.maxPerUser} />
        <p
          id={maxPerUserHintId}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          Leave blank for unlimited.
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
          aria-invalid={errors.grantAmountDollars ? true : undefined}
          defaultValue={
            item?.grantAmountCents != null
              ? String(item.grantAmountCents / 100)
              : ""
          }
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Optional. Whole dollars funded when this item is a grant. Converted to
          cents for the card grant CSV.
        </p>
        <FieldError message={errors.grantAmountDollars} />
      </div>
      <div className="flex flex-col justify-end gap-3">
        <label
          htmlFor={`${idPrefix}-isActive`}
          className="flex items-center gap-2 text-sm font-medium"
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
        <label
          htmlFor={`${idPrefix}-isPinned`}
          className="flex items-center gap-2 text-sm font-medium"
        >
          <input
            id={`${idPrefix}-isPinned`}
            type="checkbox"
            name="isPinned"
            defaultChecked={item?.isPinned ?? false}
            className="size-4 accent-govuk-black"
          />
          Pinned (shown first)
        </label>
      </div>
      <CostFields item={item} idPrefix={idPrefix} errors={errors} />
      <div className="sm:col-span-2 lg:col-span-3">
        <RegionalPricingFields
          rows={item?.regionalPrices}
          idPrefix={idPrefix}
          error={errors.regionalPrices}
        />
      </div>
      <div className="sm:col-span-2 lg:col-span-3">
        <ConsoleImageUpload
          name="imageUrl"
          prefix="shop"
          label="Image"
          defaultValue={item?.imageUrl ?? ""}
        />
        <FieldError message={errors.imageUrl} />
      </div>
    </div>
  );
}
