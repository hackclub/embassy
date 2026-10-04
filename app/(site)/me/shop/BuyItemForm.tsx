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
      <div className="govuk-notification-banner govuk-notification-banner--success" role="alert">
        <p className="text-base font-bold text-govuk-black">Your order is in!</p>
        <p className="mt-1 text-sm text-govuk-text-muted">{state.ok}</p>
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
          {/* Stays a native <select name="quantity"> because the value is posted
              to a server action; the base-ui Select is a custom combobox and
              swapping it in would change what gets submitted. The old
              `.pix-field` was pure black on a near-black card with a 3.16:1
              border — this is the GOV.UK select: 2px black edge, white ground,
              19.59:1 label-to-field contrast, and the same yellow-plus-black
              focus indicator the rest of the site uses. */}
          <select
            id={`qty-${itemId}`}
            name="quantity"
            value={qty}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
            disabled={pending || requiresPassport || atLimit || !inStock}
            className="w-auto border-2 border-govuk-black bg-white px-2 py-1 text-sm text-govuk-black focus-visible:outline-3 focus-visible:outline-govuk-yellow focus-visible:outline-offset-0 focus-visible:shadow-[0_0_0_2px_var(--govuk-black)] disabled:border-govuk-border disabled:bg-govuk-grey-1 disabled:text-govuk-text-muted"
          >
            {[...Array(maxQty)].map((_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          /* .govuk-button has no :disabled rule of its own, so the inactive
             treatment goes on as a class. pointer-events-none keeps the green
             :hover rule from firing on a button that cannot be pressed. */
          className={`govuk-button govuk-button--small disabled:pointer-events-none${
            canBuy ? "" : " govuk-button--inactive"
          }`}
          disabled={!canBuy}
          aria-busy={pending}
        >
          {pending ? "Buying..." : `Buy for ${total} credits`}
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
