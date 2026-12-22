import Link from "next/link";
import CopyButton from "./CopyButton";
import { giftButtonClass, giftQuietButtonClass } from "./giftStyles";

export default function GiftCodeResult({
  code,
  quantity,
  itemName,
  onAnother,
}: {
  code: string;
  quantity: number;
  itemName: string;
  onAnother: () => void;
}) {
  return (
    <div className="grid gap-4" role="status">
      <p className="text-sm">
        Your gift of {quantity} × {itemName} is ready. Send your friend the link or the code.
      </p>
      <p className="select-all rounded-xl border border-dashed border-black/20 px-2 py-6 text-center font-inconsolata text-2xl font-bold tracking-wider dark:border-white/25">
        {code}
      </p>
      <div className="grid gap-2">
        <CopyButton label="Copy link" path={`/me/gift/${code}`} className={giftButtonClass} />
        <CopyButton label="Copy code" text={code} className={giftQuietButtonClass} />
        <button type="button" onClick={onAnother} className={giftQuietButtonClass}>
          Buy another gift
        </button>
      </div>
      <Link href="/me/gift" className="text-center text-sm underline underline-offset-4">
        See your gifts
      </Link>
    </div>
  );
}
