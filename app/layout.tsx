import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { headers } from "next/headers";
import { Inter, Geist } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import "driver.js/dist/driver.css";
import home from "../content/home.json";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";
import ThemeInitScript from "@/components/theme/themeInitScript";
import VisitBeacon from "@/components/analytics/visitBeacon";
import PlausibleScript from "@/components/analytics/plausibleScript";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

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
      path: "../node_modules/@fontsource/inconsolata/files/inconsolata-latin-600-normal.woff2",
      weight: "600",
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
  await connection();
  // the inline theme boot needs the per-request CSP nonce.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("h-full", "antialiased", inter.variable, zarathustra.variable, runde.variable, pixelHackers.variable, inconsolata.variable, silkscreen.variable, polysans.variable, departureMono.variable, "font-sans", geist.variable)}
    >
      <head>
        <ThemeInitScript nonce={nonce} />
        <PlausibleScript nonce={nonce} />
      </head>
      <body className="min-h-full flex flex-col bg-govuk-white text-govuk-text">
        {children}
        <VisitBeacon />
      </body>
    </html>
  );
}
