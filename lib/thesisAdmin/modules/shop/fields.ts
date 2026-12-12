import type {
  ShopItemCreateInput,
  ShopItemUpdateInput,
} from "@/lib/services/shop-admin.service";
import { isShopRegion, shopRegions } from "@/lib/shop-regions";
import type { ShopRegion } from "@/lib/shop-regions";
import { invalid } from "../../errors";
import { parseStampAmount, stampField } from "../../currency";
import { fields, nullable, optional, type Field } from "../../validation";
import type { PricedRow } from "@/lib/shop-bulk-pricing";

export interface ItemBody {
  name: string | undefined;
  description: string | null | undefined;
  imageUrl: string | null | undefined;
  category: string | null | undefined;
  price: number | undefined;
  stock: number | null | undefined;
  maxPerOrder: number | undefined;
  costCents: number | null | undefined;
  grantCents: number | null | undefined;
  sourcingUrl: string | null | undefined;
  sourcingNotes: string | null | undefined;
  separateQueue: boolean | undefined;
  active: boolean | undefined;
  pinned: boolean | undefined;
}

const optionalText = (max: number) =>
  optional(nullable(fields.string({ min: 0, max })));

function itemShape(requiredKeys: {
  name: Field<string | undefined>;
  price: Field<number | undefined>;
}) {
  return {
    ...requiredKeys,
    description: optionalText(300),
    imageUrl: optionalText(2000),
    category: optionalText(40),
    stock: optional(nullable(fields.integer({ min: 0, max: 1_000_000 }))),
    maxPerOrder: optional(fields.integer({ min: -1, max: 1_000_000 })),
    costCents: optional(nullable(fields.integer({ min: 0, max: 1_000_000 }))),
    grantCents: optional(
      nullable(fields.integer({ min: 1, max: 100_000_000 })),
    ),
    sourcingUrl: optionalText(2000),
    sourcingNotes: optionalText(1000),
    separateQueue: optional(fields.boolean()),
    active: optional(fields.boolean()),
    pinned: optional(fields.boolean()),
  };
}

export const createItemShape = itemShape({
  name: fields.string({ min: 1, max: 200 }) as Field<string | undefined>,
  price: stampField() as Field<number | undefined>,
});

export const updateItemShape = itemShape({
  name: optional(fields.string({ min: 1, max: 200 })),
  price: optional(stampField()),
});

function grantDollars(
  cents: number | null | undefined,
): number | null | undefined {
  if (cents === undefined || cents === null) return cents;
  if (cents % 100 !== 0)
    throw invalid("grant_cents must be whole dollars.", "grant_cents");
  return cents / 100;
}

// keys the caller left out stay out, so an update never overwrites what it did not mention
export function toServiceInput(
  body: ItemBody,
): ShopItemCreateInput & ShopItemUpdateInput {
  const input: Record<string, unknown> = {
    name: body.name,
    description: body.description,
    imageUrl: body.imageUrl,
    category: body.category,
    price: body.price,
    stock: body.stock,
    maxPerUser: body.maxPerOrder,
    grantAmountDollars: grantDollars(body.grantCents),
    costCents: body.costCents,
    sourcingUrl: body.sourcingUrl,
    sourcingNotes: body.sourcingNotes,
    separateQueue: body.separateQueue,
    isActive: body.active,
    isPinned: body.pinned,
  };
  for (const key of Object.keys(input)) {
    if (input[key] === undefined) delete input[key];
  }
  return input as ShopItemCreateInput & ShopItemUpdateInput;
}

function regionRow(value: unknown, index: number): PricedRow {
  const name = `regions[${index}]`;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid(`${name} must be an object.`, "regions");
  }
  const row = value as Record<string, unknown>;
  const allowed = new Set(["region", "available", "price", "cost_cents"]);
  for (const key of Object.keys(row)) {
    if (!allowed.has(key))
      throw invalid(`${name}.${key} is not a known field.`, "regions");
  }
  const region = row.region;
  if (typeof region !== "string" || !isShopRegion(region)) {
    throw invalid(
      `${name}.region must be one of: ${shopRegions.join(", ")}.`,
      "regions",
    );
  }
  if (typeof row.available !== "boolean") {
    throw invalid(`${name}.available must be true or false.`, "regions");
  }
  const price =
    row.price === null || row.price === undefined
      ? null
      : parseStampAmount(row.price, `${name}.price`);
  const cost = row.cost_cents;
  if (
    cost !== undefined &&
    cost !== null &&
    (!Number.isInteger(cost) || (cost as number) < 0)
  ) {
    throw invalid(
      `${name}.cost_cents must be a whole number of cents.`,
      "regions",
    );
  }
  return {
    region: region as ShopRegion,
    price,
    hidden: !row.available,
    ...(cost === undefined ? {} : { costCents: cost as number | null }),
  };
}

export function regionRowsField(): Field<PricedRow[]> {
  return {
    optional: false,
    parse: (value) => {
      if (!Array.isArray(value) || value.length > shopRegions.length) {
        throw invalid(
          `regions must be a list of up to ${shopRegions.length} regions.`,
          "regions",
        );
      }
      return value.map(regionRow);
    },
  };
}
