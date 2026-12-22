import { MinusIcon, PlusIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { slickFocusClass } from "../cardFinish";

const stepButtonClass = `grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-black/15 hover:bg-black/[0.04] disabled:cursor-default disabled:opacity-40 dark:border-white/20 dark:hover:bg-white/10 ${slickFocusClass}`;

export default function QuantityPicker({
  text,
  quantity,
  maxQuantity,
  onTextChange,
}: {
  text: string;
  quantity: number;
  maxQuantity: number;
  onTextChange: (text: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor="quantity" className="text-sm font-bold text-govuk-black dark:text-white">
        How many
      </Label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="One fewer"
          disabled={quantity <= 1}
          onClick={() => onTextChange(String(quantity - 1))}
          className={stepButtonClass}
        >
          <MinusIcon aria-hidden="true" className="size-4" />
        </button>
        <Input
          id="quantity"
          type="number"
          inputMode="numeric"
          required
          min={1}
          max={Number.isFinite(maxQuantity) ? maxQuantity : undefined}
          step={1}
          value={Number(text) > maxQuantity ? maxQuantity : text}
          onChange={(event) => onTextChange(event.target.value)}
          onBlur={() => onTextChange(String(quantity))}
          className="h-11 w-16 rounded-xl border border-black/15 bg-transparent text-center text-base [appearance:textfield] dark:border-white/20 [&::-webkit-inner-spin-button]:appearance-none"
        />
        <button
          type="button"
          aria-label="One more"
          disabled={quantity >= maxQuantity}
          onClick={() => onTextChange(String(quantity + 1))}
          className={stepButtonClass}
        >
          <PlusIcon aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
