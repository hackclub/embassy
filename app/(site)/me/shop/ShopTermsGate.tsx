"use client";

import { useActionState } from "react";
import { acceptShopTermsAction, type ShopTermsState } from "@/app/actions/shopTerms";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { shopTerms } from "@/lib/shop-terms";

const initialState: ShopTermsState = {};

export function ShopTermsList() {
  return (
    <ul className="grid gap-2 text-sm leading-6">
      {shopTerms.map((term) => (
        <li key={term} className="flex gap-2">
          <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-current opacity-50" />
          <span>{term}</span>
        </li>
      ))}
    </ul>
  );
}

export default function ShopTermsGate() {
  const [state, formAction, pending] = useActionState(acceptShopTermsAction, initialState);

  // stays open until accepted: the page re-renders without the gate once the action saves
  return (
    <Dialog open onOpenChange={() => {}} disablePointerDismissal>
      <DialogContent showCloseButton={false} className="gap-0 p-5 sm:max-w-md sm:p-6">
        <DialogTitle className="text-lg font-medium leading-tight">Before you shop</DialogTitle>
        <DialogDescription className="mt-1 mb-4">
          every order is sourced and shipped by hand, so here&apos;s how it works
        </DialogDescription>
        <ShopTermsList />
        <form action={formAction} className="mt-5 grid gap-3">
          <label className="flex items-start gap-3 text-sm font-medium">
            <input
              type="checkbox"
              name="agree"
              required
              className="mt-0.5 size-4 shrink-0 accent-govuk-blue"
            />
            <span>I&apos;ve read and agree to the shop terms</span>
          </label>
          {state.error && (
            <p aria-live="polite" className="text-sm text-[#a12622] dark:text-red-400">
              {state.error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 justify-self-start rounded-[10px] bg-govuk-black px-4.5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60 dark:bg-white dark:text-black"
          >
            {pending ? "Saving..." : "Open the shop"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
