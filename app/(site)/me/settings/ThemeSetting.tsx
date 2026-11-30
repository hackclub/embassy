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
      className="inline-flex rounded-[10px] border border-black/12 bg-black/[0.035] p-0.5 dark:border-white/15 dark:bg-white/[0.06]"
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
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue motion-reduce:transition-none ${
              selected
                ? "bg-white text-govuk-black shadow-sm dark:bg-white/15 dark:text-white"
                : "text-govuk-text-muted hover:text-govuk-black dark:hover:text-white"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
