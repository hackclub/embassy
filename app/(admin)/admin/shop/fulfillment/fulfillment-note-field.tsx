"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * The delivery pointer an admin records when posting a prize: a grant link, a
 * tracking URL, or where the item was handed over. Shared by the row dialog,
 * the bulk bar and the drawer so the field means the same thing everywhere.
 */
export default function FulfillmentNoteField({
  id = "fulfillmentNote",
  defaultValue,
  className,
}: {
  id?: string;
  defaultValue?: string;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label htmlFor={id}>Note</Label>
      <Input
        id={id}
        name="fulfillmentNote"
        maxLength={500}
        defaultValue={defaultValue}
        placeholder="Grant link or tracking URL"
      />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Grant link, tracking URL, or where the prize was handed over. Saved on
        the order and in the audit trail.
      </p>
    </div>
  );
}

export { FulfillmentNoteField };
