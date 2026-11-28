const trackClass =
  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 motion-reduce:transition-none";

export default function SwitchControl({
  checked,
  label,
  disabled,
  onClick,
  type = "button",
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onClick?: () => void;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`${trackClass} ${checked ? "border-[#17152f] bg-[var(--yellow)]" : "border-[var(--line)] bg-[var(--lavender)]"}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block size-4.5 rounded-full transition-transform motion-reduce:transition-none ${checked ? "translate-x-5.5 bg-[#17152f]" : "translate-x-0.5 bg-[var(--ink)]"}`}
      />
    </button>
  );
}
