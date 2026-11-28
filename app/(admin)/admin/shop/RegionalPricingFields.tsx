import { Input } from "@/components/ui/input";
import { centsToDollarsInput } from "@/lib/shop-cost";
import {
  regionCostFieldName,
  regionHiddenFieldName,
  regionPriceFieldName,
} from "@/lib/shop-region-input";
import { shopRegionLabels, shopRegions } from "@/lib/shop-regions";
import type { ItemRow } from "./ShopAdminClient";

export default function RegionalPricingFields({
  rows = [],
  idPrefix,
  error,
}: {
  rows?: ItemRow["regionalPrices"];
  idPrefix: string;
  error?: string;
}) {
  const hintId = `${idPrefix}-regional-hint`;
  return (
    <fieldset className="space-y-2" aria-describedby={hintId}>
      <legend className="text-sm font-medium">Regional pricing</legend>
      <p
        id={hintId}
        className="text-xs leading-relaxed text-muted-foreground"
      >
        Region comes from the maker&apos;s Hack Club Auth address. Leave a price
        blank to use the base price, or tick hidden to remove the item there. The cost column overrides the internal cost in that region (dollars, admin only).
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shopRegions.map((region) => {
          const row = rows.find((candidate) => candidate.region === region);
          const priceId = `${idPrefix}-region-${region}-price`;
          const costId = `${idPrefix}-region-${region}-cost`;
          return (
            <div
              key={region}
              className="flex flex-wrap items-center gap-2 rounded-lg border p-2"
            >
              <label htmlFor={priceId} className="w-28 shrink-0 text-xs">
                {shopRegionLabels[region]}
              </label>
              <Input
                id={priceId}
                name={regionPriceFieldName(region)}
                type="number"
                min="0"
                step="1"
                placeholder="base"
                defaultValue={row?.price ?? ""}
                className="w-20"
              />
              <Input
                id={costId}
                name={regionCostFieldName(region)}
                inputMode="decimal"
                placeholder="cost $"
                aria-label={`${shopRegionLabels[region]} internal cost in dollars`}
                defaultValue={centsToDollarsInput(row?.costCents)}
                className="w-20"
              />
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  name={regionHiddenFieldName(region)}
                  defaultChecked={row?.hidden ?? false}
                  className="size-4 accent-govuk-black"
                />
                Hidden
              </label>
            </div>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
