"use client";

import { useActionState, useState } from "react";
import { PlusIcon } from "lucide-react";
import { upsertShopItemAction } from "@/app/actions/shop";
import type { ShopAdminFormState } from "@/app/actions/shop";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import ItemFields from "./ItemFields";
import { validateItemForm } from "./itemValidation";
import type { ItemFieldErrors } from "./itemValidation";

export default function NewItemDialog({
  categories,
}: {
  categories: string[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ShopAdminFormState, FormData>(
    upsertShopItemAction,
    undefined,
  );
  const [settled, setSettled] = useState(state);
  const [formKey, setFormKey] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<ItemFieldErrors>({});
  if (state !== settled) {
    setSettled(state);
    if (state?.ok) {
      setFormKey((key) => key + 1);
      setFieldErrors({});
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <PlusIcon aria-hidden="true" />
        New item
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>New shop item</DialogTitle>
          <DialogDescription>
            It goes live straight away unless you untick Active. You can keep
            adding items; the form clears after each one.
          </DialogDescription>
        </DialogHeader>
        <form
          key={formKey}
          action={action}
          noValidate
          onSubmit={(event) => {
            const errors = validateItemForm(new FormData(event.currentTarget));
            setFieldErrors(errors);
            if (Object.keys(errors).length > 0) event.preventDefault();
          }}
          className="space-y-4"
        >
          <FormAlerts error={state?.error} ok={state?.ok} />
          <ItemFields
            idPrefix="new-item"
            categories={categories}
            errors={fieldErrors}
          />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              Done
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
