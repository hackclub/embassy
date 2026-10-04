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
  value,
  onChange,
  className,
}: {
  id?: string;
  defaultValue?: string;
  /**
   * Optional controlled mode. Pass with `onChange` when the caller needs to read
   * the typed value -- e.g. the drawer builds its own FormData on submit, so an
   * uncontrolled field there would silently drop whatever the admin typed and
   * save the previous note instead. Omit both to keep the uncontrolled
   * `defaultValue` behaviour used inside a plain form.
   */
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
