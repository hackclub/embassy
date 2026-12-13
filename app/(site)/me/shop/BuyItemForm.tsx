"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useId, useState } from "react";
import { buyShopItemAction, type ShopFormState } from "@/app/actions/me";
import { Button } from "@/components/ui/button";
import PendingLabel from "../PendingLabel";
import HcaDetailsPrompt, { hcaNoAddressText } from "../HcaDetailsPrompt";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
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

interface BuyItemFormProps {
  itemId: string;
  itemName: string;
  price: number | null;
  balance: number;
  owned: number;
  maxPerUser?: number;
  stock?: number | null;
  inStock: boolean;
  requiresPassport?: boolean;
  needsShipping?: boolean;
  hasActiveOrder?: boolean;
  address?: MakerAddress | null;
  phoneNumber?: string | null;
  addAddressHref?: string | null;
}

export function addressLines(
  address: MakerAddress | null | undefined,
): string[] {
  if (!address) return [];
  const cityLine = [address.city, address.state].filter(Boolean).join(", ");
  const locality = [cityLine, address.postal].filter(Boolean).join(" ");
  return [address.line1, address.line2, locality, address.country].filter(
    (line): line is string => Boolean(line),
  );
}

export function HcaAddress({ address }: { address?: MakerAddress | null }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const lines = addressLines(address);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-sm font-medium text-govuk-black focus:outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:text-white"
      >
        <span>Your HCA address</span>
        <span
          aria-hidden="true"
          className="text-xs font-bold tracking-widest text-govuk-blue uppercase"
        >
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open ? (
        <div id={panelId} className="mt-2">
          {lines.length === 0 ? (
            <p className="text-sm text-govuk-text-muted dark:text-white/60">
              There is no address on your Hack Club account yet, so we have
              nowhere to post this. Add one to your Hack Club account, then
              fetch it from Hack Club Auth and it will show up here. If you are
              buying a passport we will email you a link to confirm where it
              ships.
            </p>
          ) : (
            <>
              <address className="text-sm leading-relaxed text-govuk-black not-italic dark:text-white">
                {lines.map((line, lineIndex) => (
                  <span key={lineIndex} className="block">
                    {line}
                  </span>
                ))}
              </address>
              <p className="mt-1 text-sm text-govuk-text-muted dark:text-white/60">
                This is the address on your Hack Club account. Staff use it to
                post the prize, and for a passport we still email you a link to
                confirm where it ships.
              </p>
            </>
          )}
        </div>
      ) : (
        <p className="mt-1 text-sm text-govuk-text-muted dark:text-white/60">
          {lines.length === 0
            ? "None on file yet."
            : "Hidden. We post the prize here."}
        </p>
      )}
    </div>
  );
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
  needsShipping = false,
  hasActiveOrder = false,
  address = null,
  phoneNumber = null,
  addAddressHref = null,
}: BuyItemFormProps) {
  const [state, action, pending] = useActionState<ShopFormState, FormData>(
    buyShopItemAction,
    undefined,
  );
  const [phoneValue, setPhoneValue] = useState(phoneNumber ?? "");
  const category = useSearchParams().get("category");
  const shopPath = category
    ? `/me/shop?category=${encodeURIComponent(category)}`
    : "/me/shop";
  const missingHcaDetails = needsShipping && (!address || !phoneNumber);

  if (state?.ok && state.trackUrl) {
    return (
      <div
        className="govuk-notification-banner govuk-notification-banner--success"
        role="alert"
      >
        <p className="text-base font-bold text-govuk-black dark:text-white">
          Your order is in!
        </p>
        <p className="mt-1 text-sm text-govuk-black dark:text-white">
          {state.ok}
        </p>
        <Link
          href={state.trackUrl}
          className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-govuk-blue underline underline-offset-2 hover:text-govuk-blue-hover"
        >
          Track <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>
    );
  }

  const perUser = maxPerUser < 0 ? Infinity : Math.max(0, maxPerUser - owned);
  const atLimit = perUser <= 0;
  const hasPrice = price !== null;
  const total = price ?? 0;
  const affordable = hasPrice && balance >= total;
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
          <p className="text-sm font-bold text-govuk-black dark:text-white">
            {state.error}
          </p>
        </div>
      )}
      {state?.ok && (
        <div
          className="govuk-notification-banner govuk-notification-banner--success"
          role="alert"
        >
          <p className="text-sm font-bold text-govuk-black dark:text-white">
            {state.ok}
          </p>
        </div>
      )}

      {addAddressHref && (!hasPrice || missingHcaDetails) && (
        <HcaDetailsPrompt
          redirectTo={shopPath}
          insideForm
          addAddressHref={addAddressHref}
        >
          {hcaNoAddressText}
        </HcaDetailsPrompt>
      )}

      {!addAddressHref && !hasPrice && (
        <HcaDetailsPrompt redirectTo={shopPath} insideForm>
          Prices depend on where you live. Fetch your address from Hack Club
          Auth to see the price and order this.
        </HcaDetailsPrompt>
      )}

      <HcaAddress address={address} />

      {!addAddressHref && missingHcaDetails && (
        <HcaDetailsPrompt redirectTo={shopPath} insideForm>
          We need your address and phone number to post this. Fetch them from
          your Hack Club Auth account, or type your phone number below.
        </HcaDetailsPrompt>
      )}

      {needsShipping && (
        <div>
          <Label
            htmlFor={`phone-${itemId}`}
            className="text-sm font-bold text-govuk-black dark:text-white"
          >
            Phone number
          </Label>
          <Input
            id={`phone-${itemId}`}
            name="phoneNumber"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            minLength={7}
            maxLength={32}
            pattern="\+?[\d\s\-().]{7,32}"
            value={phoneValue}
            onChange={(event) => setPhoneValue(event.target.value)}
            placeholder="+1 415 555 0132"
            aria-describedby={`phone-help-${itemId}`}
            className="mt-1 rounded-xl border border-black/15 bg-transparent text-base dark:border-white/20"
          />
          <p
            id={`phone-help-${itemId}`}
            className="mt-1 text-sm text-govuk-text-muted dark:text-white/60"
          >
            {phoneNumber
              ? "From your Hack Club account. Change it if it is out of date. "
              : ""}
            Only used so shipping couriers can reach you.
          </p>
        </div>
      )}

      <div>
        <Label
          htmlFor={`note-${itemId}`}
          className="text-sm font-bold text-govuk-black dark:text-white"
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
          className="mt-1 rounded-xl border border-black/15 bg-transparent text-base dark:border-white/20"
        />
        <p
          id={`note-help-${itemId}`}
          className="mt-1 text-sm text-govuk-text-muted dark:text-white/60"
        >
          Goes on the order for whoever packs it.
        </p>
      </div>

      <div>
        <Button
          type="submit"
          size="lg"
          disabled={!canBuy}
          aria-busy={pending}
          className="w-full rounded-xl bg-govuk-black font-polysans text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] hover:bg-govuk-black hover:opacity-85 disabled:opacity-50 dark:bg-[#ecebe8] dark:text-[#0b0c0c] dark:hover:bg-[#ecebe8]"
        >
          <PendingLabel pending={pending} label="Ordering...">
            {hasPrice
              ? `Confirm order for ${total} ${stamps(total)}`
              : "Price shown after Hack Club Auth"}
          </PendingLabel>
        </Button>
        {!pending && (
          <>
            {!inStock && (
              <p className="mt-2 text-sm text-govuk-text-muted dark:text-white/60">
                {itemName} is out of stock.
              </p>
            )}
            {inStock && atLimit && (
              <p className="mt-2 text-sm text-govuk-text-muted dark:text-white/60">
                You&apos;ve reached the limit for {itemName}.
              </p>
            )}
            {requiresPassport && hasActiveOrder && (
              <p className="mt-2 text-sm text-govuk-text-muted dark:text-white/60">
                You already have a passport on the way.
              </p>
            )}
            {inStock && !atLimit && !hasActiveOrder && hasPrice && !affordable && (
              <p className="mt-2 text-sm text-govuk-text-muted dark:text-white/60">
                You do not have enough for this one yet.
              </p>
            )}
          </>
        )}
      </div>
    </form>
  );
}
