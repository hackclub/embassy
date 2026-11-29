import { connectHcaDetails } from "@/app/actions/hcaDetails";

const buttonClass =
  "shrink-0 rounded-xl bg-govuk-black px-5 py-3 font-polysans text-sm font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-[#ecebe8] dark:text-[#0b0c0c]";
const wrapClass =
  "mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/15 p-4 dark:border-white/20";

export default function HcaDetailsPrompt({
  redirectTo,
  insideForm = false,
  children,
}: {
  redirectTo: string;
  insideForm?: boolean;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <input type="hidden" name="redirectTo" value={redirectTo} />
      <p className="min-w-0 flex-1 basis-56 font-sans text-sm text-govuk-text-muted dark:text-white/60">
        {children}
      </p>
      {insideForm ? (
        <button
          type="submit"
          formAction={connectHcaDetails}
          formNoValidate
          className={buttonClass}
        >
          Fetch from Hack Club Auth
        </button>
      ) : (
        <button type="submit" className={buttonClass}>
          Fetch from Hack Club Auth
        </button>
      )}
    </>
  );

  if (insideForm) return <div className={wrapClass}>{body}</div>;
  return (
    <form action={connectHcaDetails} className={wrapClass}>
      {body}
    </form>
  );
}
