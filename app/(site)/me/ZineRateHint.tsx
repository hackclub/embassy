import { CREDITS_PER_HOUR, zineCreditsPerHour } from "@/lib/constants";

export default function ZineRateHint({
  hasZine,
  approved,
  zineBonus,
}: {
  hasZine: boolean;
  approved: boolean;
  zineBonus: boolean;
}) {
  let text: string | null = null;
  if (approved) {
    text = zineBonus
      ? `paid at the zine rate: ${zineCreditsPerHour} stamps/h`
      : `paid at ${CREDITS_PER_HOUR} stamps/h`;
  } else if (hasZine) {
    text = `your zine earns ${zineCreditsPerHour} stamps/h when this is approved`;
  } else {
    text = `add a zine to earn ${zineCreditsPerHour} stamps/h instead of ${CREDITS_PER_HOUR}`;
  }
  return <p className="text-sm text-govuk-text-muted">{text}</p>;
}
