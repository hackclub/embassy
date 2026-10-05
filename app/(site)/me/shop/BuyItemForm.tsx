"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { buyShopItemAction, type ShopFormState } from "@/app/actions/me";
import { Button } from "@/components/ui/button";

interface BuyItemFormProps {
  itemId: string;
  itemName: string;
  price: number;
  balance: number;
  owned: number;
  maxPerUser?: number;
  inStock: boolean;
  requiresPassport?: boolean;
  hasActiveOrder?: boolean;
}

export default function BuyItemForm({
  itemId,
  itemName,
  price,
  balance,
  owned,
  maxPerUser = -1,
  inStock,
  requiresPassport = false,
  hasActiveOrder = false,
}: BuyItemFormProps) {
  const [state, action, pending] = useActionState<ShopFormState, FormData>(
    buyShopItemAction,
    undefined
  );
  const [quantity, setQuantity] = useState(1);

  if (state?.ok && state.trackUrl) {
    return (
      <div className="govuk-notification-banner govuk-notification-banner--success" role="alert">
        <p className="text-base font-bold text-govuk-black">Your order is in!</p>
        <p className="mt-1 text-sm text-govuk-black">{state.ok}</p>
        <Link
          href={state.trackUrl}
          className="mt-2 inline-block text-sm font-bold text-govuk-blue underline underline-offset-2 hover:text-govuk-blue-hover"
        >
          Track <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>
    );
  }

  const remaining = maxPerUser < 0 ? Infinity : Math.max(0, maxPerUser - owned);
  const atLimit = remaining <= 0;
  const maxQty = Math.min(
    5,
    requiresPassport ? 1 : remaining === Infinity ? 5 : Math.floor(remaining)
  );
  const qty = requiresPassport ? 1 : Math.min(Math.max(1, quantity), Math.max(1, maxQty));
  const total = price * qty;
  const canBuy = !pending && inStock && !atLimit && !hasActiveOrder && balance >= total;

  return (
    <div>
      {state?.error && (
        <div
          className="govuk-notification-banner govuk-notification-banner--error"
          role="alert"
        >
          <p className="text-sm font-bold text-govuk-black">{state.error}</p>
        </div>
      )}
      {state?.ok && !state.trackUrl && (
        <div
          className="govuk-notification-banner govuk-notification-banner--success"
          role="alert"
        >
          <p className="text-sm font-bold text-govuk-black">{state.ok}</p>
        </div>
      )}
      <form action={action} className="flex items-end gap-3">
        <input type="hidden" name="itemId" value={itemId} />
        <div>
          <label
            htmlFor={`qty-${itemId}`}
            className="mb-1 block text-xs font-bold text-govuk-black"
          >
            Qty
          </label>
          <select
            id={`qty-${itemId}`}
            name="quantity"
            value={qty}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
            disabled={pending || requiresPassport || atLimit || !inStock}
            className="w-auto rounded-lg border-2 border-govuk-black bg-white px-2 py-1 text-sm text-govuk-black focus-visible:border-govuk-blue focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-focus focus-visible:shadow-[0_2px_0_var(--govuk-black)] disabled:border-govuk-grey-2 disabled:bg-govuk-grey-1 disabled:text-govuk-text-muted"
          >
            {[...Array(maxQty)].map((_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="submit"
          size="lg"
          disabled={!canBuy}
          aria-busy={pending}
          className="bg-govuk-green text-govuk-white hover:bg-govuk-green-dark disabled:bg-govuk-grey-1 disabled:text-govuk-grey-4 disabled:hover:bg-govuk-grey-1"
        >
          {pending ? "Buying..." : `Buy for ${total} credits`}
        </Button>
      </form>
      {!pending && (
        <>
          {!inStock && <p className="mt-2 text-sm text-govuk-text-muted">{itemName} is out of stock.</p>}
          {inStock && atLimit && (
            <p className="mt-2 text-sm text-govuk-text-muted">
              You&apos;ve reached the limit for {itemName}.
            </p>
          )}
          {inStock && !atLimit && !hasActiveOrder && balance < total && (
            <p className="mt-2 text-sm text-govuk-text-muted">
              You need {total - balance} more credit{total - balance === 1 ? "" : "s"}.
            </p>
          )}
          {requiresPassport && hasActiveOrder && (
            <p className="mt-2 text-sm text-govuk-text-muted">
              You already have a passport on the way.
            </p>
          )}
        </>
      )}
    </div>
  );
}