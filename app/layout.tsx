import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Inter, Geist, Barlow_Condensed } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import home from "../content/home.json";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { THEME_INIT_SCRIPT } from "@/components/theme/ThemeToggle";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  variable: "--font-barlow-condensed",
  weight: ["500", "600", "700"],
  display: "swap",
});

const departureMono = localFont({
  variable: "--font-departure",
  src: "./fonts/DepartureMono-Regular.woff2",
  display: "swap",
});

const zarathustra = localFont({
  variable: "--font-zarathustra",
  src: "./fonts/zarathustra.otf",
  display: "swap",
});

const runde = localFont({
  variable: "--font-runde",
  src: [
    {
      path: "../node_modules/@fontsource/open-runde/files/open-runde-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource/open-runde/files/open-runde-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource/open-runde/files/open-runde-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  display: "swap",
});

const inter = Inter({
  variable: "--font-gds",
  subsets: ["latin"],
  display: "swap",
});

const pixelHackers = localFont({
  variable: "--font-pixel-hackers",
  src: "./fonts/PixelHackers.woff2",
  display: "swap",
  adjustFontFallback: false,
});

const inconsolata = localFont({
  variable: "--font-inconsolata",
  src: [
    {
      path: "../node_modules/@fontsource/inconsolata/files/inconsolata-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource/inconsolata/files/inconsolata-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  display: "swap",
});

const silkscreen = localFont({
  variable: "--font-silkscreen",
  src: [
    {
      path: "../node_modules/@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource/silkscreen/files/silkscreen-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  display: "swap",
  adjustFontFallback: false,
});

const polysans = localFont({
  variable: "--font-polysans",
  src: [
    {
      path: "./fonts/PolySans-Neutral.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./fonts/PolySans-Median.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: home.metaTitle,
    template: `%s – ${BRAND}`,
  },
  description: home.heroIntro,
  openGraph: {
    title: home.metaTitle,
    description: home.heroIntro,
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0c0c",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Nonces are request-specific: a prerendered shell cannot carry the proxy's
  // nonce. This opts every page into dynamic rendering (no static/ISR cache).
  await connection();

  return (
    <html
      lang="en"
      // The theme script sets className on this element before React hydrates, so
      // React would otherwise log a mismatch on every load.
      suppressHydrationWarning
      className={cn("h-full", "antialiased", inter.variable, zarathustra.variable, runde.variable, pixelHackers.variable, inconsolata.variable, silkscreen.variable, polysans.variable, departureMono.variable, barlowCondensed.variable, "font-sans", geist.variable)}
    >
      <head>
        {/* Before first paint, or every dark mode load flashes white. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-govuk-white text-govuk-text">
        {children}
      </body>
    </html>
  );
}
