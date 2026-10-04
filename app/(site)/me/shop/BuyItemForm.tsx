"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { buyShopItemAction, type ShopFormState } from "@/app/actions/me";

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
      <div className="border-2 border-pix-yellow bg-pix-yellow/10 px-4 py-3" role="alert">
        <p className="font-inconsolata font-bold uppercase text-pix-yellow">
          Your order is in!
        </p>
        <p className="text-sm text-govuk-text-muted">{state.ok}</p>
        <Link href={state.trackUrl} className="pix-link mt-2 inline-block font-inconsolata text-sm font-bold uppercase">
          Track →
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
        <div className="mb-3 border-2 border-pix-magenta bg-pix-magenta/10 px-3 py-2" role="alert">
          <p className="font-inconsolata text-sm font-bold uppercase text-pix-magenta">
            {state.error}
          </p>
        </div>
      )}
      {state?.ok && !state.trackUrl && (
        <div className="mb-3 border-2 border-pix-yellow bg-pix-yellow/10 px-3 py-2">
          <p className="font-inconsolata text-sm font-bold uppercase text-pix-yellow">
            {state.ok}
          </p>
        </div>
      )}
      <form action={action} className="flex items-end gap-2">
        <input type="hidden" name="itemId" value={itemId} />
        <div>
          <label
            htmlFor={`qty-${itemId}`}
            className="mb-1 block font-inconsolata text-xs font-bold uppercase text-govuk-text-muted"
          >
            Qty
          </label>
          <select
            id={`qty-${itemId}`}
            name="quantity"
            value={qty}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
            disabled={pending || requiresPassport || atLimit || !inStock}
            className="pix-field w-auto px-2 py-1 text-sm"
          >
            {[...Array(maxQty)].map((_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="pix-btn pix-btn--sm" disabled={!canBuy}>
          <span className="pix-btn__label">
            {pending ? "Buying..." : `Buy for ${total} credits`}
          </span>
        </button>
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
