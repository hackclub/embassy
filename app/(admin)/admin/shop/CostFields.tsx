import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { centsToDollarsInput } from "@/lib/shop-cost";
import type { ItemFieldErrors } from "./itemValidation";
import type { ItemRow } from "./ShopAdminClient";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

export default function CostFields({
  item,
  idPrefix,
  errors,
}: {
  item?: ItemRow;
  idPrefix: string;
  errors: ItemFieldErrors;
}) {
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-cost`}>Internal cost ($)</Label>
        <Input
          id={`${idPrefix}-cost`}
          name="costDollars"
          inputMode="decimal"
          placeholder="e.g. 4.50"
          aria-invalid={errors.costDollars ? true : undefined}
          defaultValue={centsToDollarsInput(item?.costCents)}
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          What one unit costs us. Admin only, never shown to makers.
        </p>
        <FieldError message={errors.costDollars} />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${idPrefix}-sourcingUrl`}>Sourcing link</Label>
        <Input
          id={`${idPrefix}-sourcingUrl`}
          name="sourcingUrl"
          type="url"
          maxLength={2000}
          placeholder="https://"
          aria-invalid={errors.sourcingUrl ? true : undefined}
          defaultValue={item?.sourcingUrl ?? ""}
        />
        <FieldError message={errors.sourcingUrl} />
      </div>
      <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
        <Label htmlFor={`${idPrefix}-sourcingNotes`}>Sourcing notes</Label>
        <Textarea
          id={`${idPrefix}-sourcingNotes`}
          name="sourcingNotes"
          rows={2}
          maxLength={1000}
          aria-invalid={errors.sourcingNotes ? true : undefined}
          defaultValue={item?.sourcingNotes ?? ""}
        />
        <FieldError message={errors.sourcingNotes} />
      </div>
      <label
        htmlFor={`${idPrefix}-separateQueue`}
        className="flex items-center gap-2 text-sm font-medium sm:col-span-2 lg:col-span-3"
      >
        <input
          id={`${idPrefix}-separateQueue`}
          type="checkbox"
          name="separateQueue"
          defaultChecked={item?.separateQueue ?? false}
          className="size-4 accent-govuk-black"
        />
        Fulfil in the passport &amp; ID queue (keeps it out of the normal queue)
      </label>
    </>
  );
}
