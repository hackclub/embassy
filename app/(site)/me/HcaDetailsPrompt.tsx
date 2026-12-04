import { connectHcaDetails } from "@/app/actions/hcaDetails";
import HcaFetchButton from "./HcaFetchButton";

const buttonClass =
  "shrink-0 rounded-xl bg-govuk-black px-5 py-3 font-polysans text-sm font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:cursor-wait disabled:opacity-60 dark:bg-[#ecebe8] dark:text-[#0b0c0c]";
const secondaryButtonClass =
  "shrink-0 rounded-xl border border-black/15 px-5 py-3 font-polysans text-sm font-medium text-govuk-black transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:cursor-wait disabled:opacity-60 dark:border-white/20 dark:text-white";
const wrapClass =
  "mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/15 p-4 dark:border-white/20";

export const hcaNoAddressText =
  "Hack Club Auth doesn't have an address for you yet, so prices and shipping can't work. Add one there, then fetch it again.";

export default function HcaDetailsPrompt({
  redirectTo,
  insideForm = false,
  addAddressHref = null,
  children,
}: {
  redirectTo: string;
  insideForm?: boolean;
  addAddressHref?: string | null;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <input type="hidden" name="redirectTo" value={redirectTo} />
      <p className="min-w-0 flex-1 basis-56 font-sans text-sm text-govuk-text-muted dark:text-white/60">
        {children}
      </p>
      <div className="flex min-w-0 max-w-full flex-wrap gap-2">
        {addAddressHref && (
          <a href={addAddressHref} className={buttonClass}>
            Add an address on Hack Club Auth
          </a>
        )}
        <HcaFetchButton
          className={addAddressHref ? secondaryButtonClass : buttonClass}
        >
          {addAddressHref ? "Fetch again" : "Fetch from Hack Club Auth"}
        </HcaFetchButton>
      </div>
    </>
  );

  if (insideForm) return <div className={wrapClass}>{body}</div>;
  return (
    <form action={connectHcaDetails} className={wrapClass}>
      {body}
    </form>
  );
}
