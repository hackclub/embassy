import { isHttpsUrl, parseCostDollars } from "@/lib/shop-cost";
import { regionalPriceFormError } from "@/lib/shop-region-input";

export type ItemFieldErrors = Partial<
  Record<
    | "name"
    | "price"
    | "stock"
    | "maxPerUser"
    | "grantAmountDollars"
    | "imageUrl"
    | "costDollars"
    | "sourcingUrl"
    | "sourcingNotes"
    | "regionalPrices",
    string
  >
>;

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function wholeNumberError(
  value: string,
  minimum: number,
  label: string,
): string | undefined {
  if (value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return `${label} must be a whole number.`;
  if (parsed < minimum) return `${label} can't be below ${minimum}.`;
  return undefined;
}

export function validateItemForm(formData: FormData): ItemFieldErrors {
  const errors: ItemFieldErrors = {};

  const name = text(formData, "name");
  if (name.length < 2) errors.name = "Enter a name of at least 2 characters.";

  const price = text(formData, "price");
  errors.price =
    price === "" ? "Enter a price." : wholeNumberError(price, 0, "Price");
  errors.stock = wholeNumberError(text(formData, "stock"), -1, "Stock");
  errors.maxPerUser = wholeNumberError(
    text(formData, "maxPerUser"),
    -1,
    "Max per user",
  );

  const grant = text(formData, "grantAmountDollars");
  errors.grantAmountDollars = wholeNumberError(grant, 1, "Grant amount");

  const imageUrl = text(formData, "imageUrl");
  if (imageUrl !== "" && !URL.canParse(imageUrl))
    errors.imageUrl = "Enter a valid image URL.";

  if (parseCostDollars(text(formData, "costDollars")) === "invalid") {
    errors.costDollars = "Enter a cost between $0 and $10,000, like 4.50.";
  }

  const sourcingUrl = text(formData, "sourcingUrl");
  if (sourcingUrl !== "" && !isHttpsUrl(sourcingUrl)) {
    errors.sourcingUrl = "Sourcing link must be a valid https:// address.";
  }
  if (text(formData, "sourcingNotes").length > 1000) {
    errors.sourcingNotes = "Sourcing notes can't be over 1000 characters.";
  }

  errors.regionalPrices = regionalPriceFormError(formData);

  for (const key of Object.keys(errors) as (keyof ItemFieldErrors)[]) {
    if (errors[key] === undefined) delete errors[key];
  }
  return errors;
}
