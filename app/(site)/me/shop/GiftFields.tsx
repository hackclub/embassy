import { giftMaxMessageLength } from "@/lib/shopGiftCode";
import { shopRegionLabels, shopRegions } from "@/lib/shop-regions";
import { slickFocusClass, slickSolidClass } from "../cardFinish";
import { giftFieldClass } from "../gift/giftStyles";

const modes = [
  { asGift: false, label: "For me" },
  { asGift: true, label: "As a gift" },
];

export function BuyModeSwitch({
  asGift,
  onChange,
}: {
  asGift: boolean;
  onChange: (asGift: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Who is this for"
      className="grid grid-cols-2 gap-1 rounded-xl bg-black/[0.05] p-1 dark:bg-white/[0.07]"
    >
      {modes.map((mode) => (
        <button
          key={mode.label}
          type="button"
          aria-pressed={mode.asGift === asGift}
          onClick={() => onChange(mode.asGift)}
          className={`min-h-10 cursor-pointer rounded-lg text-sm font-medium ${slickFocusClass} ${
            mode.asGift === asGift ? slickSolidClass : ""
          }`}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}

export default function GiftFields({
  region,
  onRegionChange,
}: {
  region: string;
  onRegionChange: (region: string) => void;
}) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor="giftRegion" className="text-sm font-bold">
          Where does your friend live?
        </label>
        <select
          id="giftRegion"
          name="region"
          required
          value={region}
          onChange={(event) => onRegionChange(event.target.value)}
          className={`${giftFieldClass} h-11 dark:bg-[#1c1c1f]`}
        >
          <option value="" disabled>
            Pick a place
          </option>
          {shopRegions.map((value) => (
            <option key={value} value={value}>
              {shopRegionLabels[value]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="giftMessage" className="text-sm font-bold">
          Message (optional)
        </label>
        <textarea
          id="giftMessage"
          name="message"
          rows={3}
          maxLength={giftMaxMessageLength}
          className={`${giftFieldClass} py-2`}
        />
      </div>
    </div>
  );
}
