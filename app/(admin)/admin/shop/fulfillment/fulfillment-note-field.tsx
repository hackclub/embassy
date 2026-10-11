"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function FulfillmentNoteField({
  id = "fulfillmentNote",
  defaultValue,
  value,
  onChange,
  className,
}: {
  id?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label htmlFor={id}>Note</Label>
      <Input
        id={id}
        name="fulfillmentNote"
        maxLength={500}
        {...(onChange
          ? { value: value ?? "", onChange: (e) => onChange(e.target.value) }
          : { defaultValue })}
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
