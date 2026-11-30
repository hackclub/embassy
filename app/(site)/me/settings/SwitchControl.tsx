const trackClass =
  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-black/10 transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:opacity-50 motion-reduce:transition-none dark:border-white/15";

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
      className={`${trackClass} ${checked ? "bg-govuk-black dark:bg-white" : "bg-black/15 dark:bg-white/15"}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block size-4.5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none dark:bg-[#1c1c1f] ${checked ? "translate-x-5.5" : "translate-x-0.5"} ${checked ? "dark:bg-[#1c1c1f]" : "dark:bg-white"}`}
      />
    </button>
  );
}
