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
    text = `earns ${zineCreditsPerHour} stamps/h if your reviewer accepts the zine`;
  } else {
    text = `add a zine to earn ${zineCreditsPerHour} stamps/h instead of ${CREDITS_PER_HOUR}`;
  }
  return (
    <div className="text-sm text-govuk-text-muted">
      <p>{text}</p>
      {!approved && <p>made by you, not AI. PDF in your repo, picture in your README</p>}
    </div>
  );
}
