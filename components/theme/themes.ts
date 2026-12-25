// every look a person can pick. their colors are in app/themes.css
export const themes = {
  light: { label: "Light", dark: false },
  dark: { label: "Dark", dark: true },
  charcoal: { label: "Charcoal", dark: true },
  latte: { label: "Latte", name: "Catppuccin Latte", dark: false },
  mocha: { label: "Mocha", name: "Catppuccin Mocha", dark: true },
  nord: { label: "Nord", dark: true },
  gruvbox: { label: "Gruvbox", dark: true },
  rose: { label: "Rosé", name: "Rosé Pine", dark: true },
} satisfies Record<string, { label: string; name?: string; dark: boolean }>;

export type Theme = keyof typeof themes;
export type ThemePreference = Theme | "system";

export const themeIds = Object.keys(themes) as Theme[];

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && Object.hasOwn(themes, value);
}

// the site's own light and dark need no colors on top
export function hasPalette(theme: Theme): boolean {
  return theme !== "light" && theme !== "dark";
}

// in the order of the pickers. auto follows the device
export const themeChoices: { id: ThemePreference; label: string; name: string }[] = [
  { id: "system", label: "Auto", name: "Same as my device" },
  ...themeIds.map((id) => {
    const theme: { label: string; name?: string } = themes[id];
    return { id, label: theme.label, name: theme.name ?? theme.label };
  }),
];
