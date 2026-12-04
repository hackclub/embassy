"use client";

export default function ReshipConsent({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex max-w-sm items-start gap-2.5 text-xs leading-snug text-govuk-text-muted">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-govuk-black"
      />
      <span>
        I&apos;ve made significant progress since my last ship. I know that
        shipping again without real new work can get this project permanently
        rejected.
      </span>
    </label>
  );
}
