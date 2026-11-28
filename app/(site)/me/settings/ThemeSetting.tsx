"use client";

import {
  setThemePreference,
  useThemePreference,
  type ThemePreference,
} from "@/components/theme/ThemeToggle";

const options: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export default function ThemeSetting() {
  const preference = useThemePreference();

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="inline-flex max-w-full flex-wrap gap-0.5 border border-[var(--line)] bg-[var(--paper)] p-0.5"
    >
      {options.map((option) => {
        const selected = preference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setThemePreference(option.value)}
            className={`border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none sm:px-4 ${
              selected
                ? "border-[#17152f] bg-[var(--yellow)] text-[#17152f]"
                : "border-transparent text-[var(--muted-ink)] hover:bg-[var(--lavender)] hover:text-[var(--ink)]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
