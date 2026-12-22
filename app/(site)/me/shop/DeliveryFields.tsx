"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { slickPanelClass } from "../cardFinish";
import HcaDetailsPrompt, { hcaNoAddressText } from "../HcaDetailsPrompt";
import { HcaAddress, type MakerAddress } from "./HcaAddress";
import type { ShopItem } from "./ShopItemCard";

const maxNoteLength = 500;
const labelClass = "text-sm leading-none font-bold text-govuk-black dark:text-white";
const helpClass = "mt-1 text-sm text-govuk-text-muted dark:text-white/60";
const fieldClass =
  "mt-1 rounded-xl border border-black/15 bg-transparent text-base dark:border-white/20";

export default function DeliveryFields({
  item,
  address,
  phoneNumber,
  addAddressHref,
  returnPath,
}: {
  item: Pick<ShopItem, "price" | "needsShipping" | "requiresPassport">;
  address: MakerAddress | null;
  phoneNumber: string | null;
  addAddressHref: string | null;
  returnPath: string;
}) {
  const [phoneValue, setPhoneValue] = useState(phoneNumber ?? "");
  const usesAddress = item.needsShipping || item.requiresPassport;
  const missingDetails = item.needsShipping && (!address || !phoneNumber);
  const missingText = address
    ? "We need a phone number to post this. Fetch it from Hack Club Auth, or type it below."
    : "We need your address to post this. Fetch it from Hack Club Auth.";

  return (
    <section className={`${slickPanelClass} min-w-0 p-5`}>
      <h2 className="mb-4 text-xl font-medium">
        {usesAddress ? "Delivery" : "Anything to add?"}
      </h2>

      {(item.price === null || missingDetails) && (
        <HcaDetailsPrompt redirectTo={returnPath} insideForm addAddressHref={addAddressHref}>
          {addAddressHref
            ? hcaNoAddressText
            : item.price === null
              ? "Prices depend on where you live. Fetch your address from Hack Club Auth to see the price and order this."
              : missingText}
        </HcaDetailsPrompt>
      )}

      <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
        {usesAddress && (
          <div className={item.needsShipping ? undefined : "sm:col-span-2"}>
            <HcaAddress address={address} redirectTo={returnPath} />
          </div>
        )}

        {item.needsShipping && (
          <div>
            <Label htmlFor="phoneNumber" className={labelClass}>
              Phone number
            </Label>
            <Input
              id="phoneNumber"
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
              aria-describedby="phoneHelp"
              className={`${fieldClass} h-11`}
            />
            <p id="phoneHelp" className={helpClass}>
              {phoneNumber
                ? "From your Hack Club account. Change it if it is out of date. "
                : ""}
              Only used so couriers can reach you.
            </p>
          </div>
        )}

        <div className="sm:col-span-2">
          <Label htmlFor="orderNote" className={labelClass}>
            Order notes (optional)
          </Label>
          <Textarea
            id="orderNote"
            name="note"
            rows={3}
            maxLength={maxNoteLength}
            placeholder="Anything staff should know about this order."
            className={fieldClass}
          />
        </div>
      </div>
    </section>
  );
}
