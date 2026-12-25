"use client";

import { Menu } from "@base-ui/react/menu";
import ThemeTile from "./ThemeTile";
import { turnTheme, useThemePreference } from "./ThemeToggle";
import { isTheme, themeChoices } from "./themes";

// the looks inside a menu, which stays open so several can be tried
export default function ThemeMenuTiles() {
  const preference = useThemePreference();
  return (
    <Menu.RadioGroup
      aria-label="Theme"
      value={preference}
      onValueChange={(next: unknown) => turnTheme(isTheme(next) ? next : "system")}
      className="grid grid-cols-3 gap-1 p-1"
    >
      {themeChoices.map(({ id, label, name }) => (
        <Menu.RadioItem
          key={id}
          value={id}
          closeOnClick={false}
          aria-label={name}
          className="group cursor-pointer rounded-lg p-1 text-center font-polysans text-xs outline-none data-highlighted:bg-accent"
        >
          <span className="block rounded-lg ring-1 ring-foreground/20 group-data-checked:ring-2 group-data-checked:ring-foreground">
            <ThemeTile theme={id} />
          </span>
          <span className="mt-1 block leading-none">{label}</span>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
}
