"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { buyShopItemAction, type ShopFormState } from "@/app/actions/me";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { stamps } from "./stamps";

export interface MakerAddress {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postal: string | null;
  country: string | null;
}

const MAX_NOTE = 500;

const MAX_QUANTITY = 5;

interface BuyItemFormProps {
  itemId: string;
  itemName: string;
  price: number;
  balance: number;
  owned: number;
  maxPerUser?: number;
  stock?: number | null;
  inStock: boolean;
  requiresPassport?: boolean;
  hasActiveOrder?: boolean;
  address?: MakerAddress | null;
}

export function addressLines(address: MakerAddress | null | undefined): string[] {
  if (!address) return [];
  const cityLine = [address.city, address.state].filter(Boolean).join(", ");
  const locality = [cityLine, address.postal].filter(Boolean).join(" ");
  return [address.line1, address.line2, locality, address.country].filter(
    (line): line is string => Boolean(line),
  );
}

export function HcaAddress({ address }: { address?: MakerAddress | null }) {
  const lines = addressLines(address);
  return (
    <div>
      <p className="text-sm font-bold text-govuk-black">Your HCA address</p>
      {lines.length === 0 ? (
        <p className="mt-1 text-sm text-govuk-text-muted">
          There is no address on your Hack Club account yet, so we have nowhere
          to post this. Add one to your Hack Club account and sign in again and
          it will show up here. If you are buying a passport we will email you
          a link to confirm where it ships.
        </p>
      ) : (
        <>
          <address className="mt-1 text-sm leading-relaxed text-govuk-black not-italic">
            {lines.map((line, i) => (
              <span key={i} className="block">
                {line}
              </span>
            ))}
          </address>
          <p className="mt-1 text-sm text-govuk-text-muted">
            This is the address on your Hack Club account. Staff use it to post
            the prize, and for a passport we still email you a link to confirm
            where it ships.
          </p>
        </>
      )}
    </div>
  );
}

function quantityCeiling({
  maxPerUser,
  owned,
  stock,
  requiresPassport,
}: {
  maxPerUser: number;
  owned: number;
  stock: number | null;
  requiresPassport: boolean;
}): number {
  if (requiresPassport) return 1;
  const perUser = maxPerUser < 0 ? Infinity : Math.max(0, maxPerUser - owned);
  const inStock = stock === null || stock < 0 ? Infinity : stock;
  return Math.max(1, Math.min(MAX_QUANTITY, perUser, inStock));
}

export default function BuyItemForm({
  itemId,
  itemName,
  price,
  balance,
  owned,
  maxPerUser = -1,
  stock = null,
  inStock,
  requiresPassport = false,
  hasActiveOrder = false,
  address = null,
}: BuyItemFormProps) {
  const [state, action, pending] = useActionState<ShopFormState, FormData>(
    buyShopItemAction,
    undefined,
  );
  const [quantity, setQuantity] = useState(1);

  if (state?.ok && state.trackUrl) {
    return (
      <div
        className="govuk-notification-banner govuk-notification-banner--success"
        role="alert"
      >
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

  const perUser = maxPerUser < 0 ? Infinity : Math.max(0, maxPerUser - owned);
  const atLimit = perUser <= 0;
  const inStockCount = stock === null || stock < 0 ? Infinity : stock;
  const ceiling = Math.max(
    1,
    quantityCeiling({ maxPerUser, owned, stock, requiresPassport }),
  );
  const capped =
    !requiresPassport &&
    ceiling < MAX_QUANTITY &&
    ceiling === Math.min(perUser, inStockCount);
  const qty = Math.min(Math.max(1, quantity), ceiling);
  const total = price * qty;
  const affordable = balance >= total;
  const canBuy =
    !pending && inStock && !atLimit && !hasActiveOrder && affordable;

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="itemId" value={itemId} />

      {state?.error && (
        <div
          className="govuk-notification-banner govuk-notification-banner--error"
          role="alert"
        >
          <p className="text-sm font-bold text-govuk-black">{state.error}</p>
        </div>
      )}
      {state?.ok && (
        <div
          className="govuk-notification-banner govuk-notification-banner--success"
          role="alert"
        >
          <p className="text-sm font-bold text-govuk-black">{state.ok}</p>
        </div>
      )}

      <div>
        <Label
          htmlFor={`qty-${itemId}`}
          className="text-sm font-bold text-govuk-black"
        >
          Quantity
        </Label>
        <select
          id={`qty-${itemId}`}
          name="quantity"
          value={qty}
          onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
          disabled={pending || requiresPassport || atLimit || !inStock}
          aria-describedby={`qty-help-${itemId}`}
          className="mt-1 w-20 rounded-lg border-2 border-govuk-black bg-white px-2 py-1.5 text-base text-govuk-black focus-visible:border-govuk-blue focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-focus focus-visible:shadow-[0_2px_0_var(--govuk-black)] disabled:border-govuk-grey-2 disabled:bg-govuk-grey-1 disabled:text-govuk-text-muted"
        >
          {Array.from({ length: ceiling }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
        <p id={`qty-help-${itemId}`} className="mt-1 text-sm text-govuk-text-muted">
          {!inStock
            ? "Nothing left to order."
            : requiresPassport
              ? "One passport per order."
              : atLimit
                ? `You have already bought every ${itemName} you can.`
                : capped
                  ? `Up to ${ceiling} in one order. That is your limit.`
                  : `Up to ${ceiling} in one order.`}
        </p>
      </div>

      <HcaAddress address={address} />

      <div>
        <Label
          htmlFor={`note-${itemId}`}
          className="text-sm font-bold text-govuk-black"
        >
          Order notes (optional)
        </Label>
        <Textarea
          id={`note-${itemId}`}
          name="note"
          rows={3}
          maxLength={MAX_NOTE}
          placeholder="Anything staff should know when they post this."
          aria-describedby={`note-help-${itemId}`}
          className="mt-1 rounded-lg border-2 border-govuk-black text-base"
        />
        <p id={`note-help-${itemId}`} className="mt-1 text-sm text-govuk-text-muted">
          Goes on the order for whoever packs it.
        </p>
      </div>

      <div>
        <Button
          type="submit"
          size="lg"
          disabled={!canBuy}
          aria-busy={pending}
          className="w-full bg-govuk-green text-govuk-white hover:bg-govuk-green-dark disabled:bg-govuk-grey-1 disabled:text-govuk-grey-4 disabled:hover:bg-govuk-grey-1"
        >
          {pending
            ? "Ordering..."
            : `Confirm order for ${total} ${stamps(total)}`}
        </Button>
        {!pending && (
          <>
            {!inStock && (
              <p className="mt-2 text-sm text-govuk-text-muted">
                {itemName} is out of stock.
              </p>
            )}
            {inStock && atLimit && (
              <p className="mt-2 text-sm text-govuk-text-muted">
                You&apos;ve reached the limit for {itemName}.
              </p>
            )}
            {requiresPassport && hasActiveOrder && (
              <p className="mt-2 text-sm text-govuk-text-muted">
                You already have a passport on the way.
              </p>
            )}
            {inStock &&
              !atLimit &&
              !hasActiveOrder &&
              !affordable && (
                <p className="mt-2 text-sm text-govuk-text-muted">
                  You need {total - balance} more {stamps(total - balance)} for{" "}
                  {qty} of them.
                </p>
              )}
          </>
        )}
      </div>
    </form>
  );
}
