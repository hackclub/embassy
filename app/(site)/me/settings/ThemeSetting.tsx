"use client";

import ThemeTile from "@/components/theme/ThemeTile";
import { turnTheme, useThemePreference } from "@/components/theme/ThemeToggle";
import { themeChoices } from "@/components/theme/themes";

export default function ThemeSetting() {
  const preference = useThemePreference();

  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2 sm:grid-cols-9">
      {themeChoices.map(({ id, label, name }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={preference === id}
          aria-label={name}
          onClick={() => turnTheme(id)}
          className="group cursor-pointer rounded-lg text-center text-xs text-govuk-text-muted transition-colors hover:text-govuk-black focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-govuk-blue aria-checked:text-govuk-black motion-reduce:transition-none"
        >
          <span className="block rounded-lg ring-1 ring-govuk-black/20 group-aria-checked:ring-2 group-aria-checked:ring-govuk-black">
            <ThemeTile theme={id} />
          </span>
          <span className="mt-1.5 block">{label}</span>
        </button>
      ))}
    </div>
  );
}
