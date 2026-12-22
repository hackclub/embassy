import { Caveat, Fraunces, Fredoka, Space_Grotesk, Space_Mono } from 'next/font/google';
import type { FontId } from '@/lib/profile/fonts';

// no preload, so a visitor only downloads the font the page actually uses
const clean = Space_Grotesk({ subsets: ['latin'], preload: false });
const rounded = Fredoka({ subsets: ['latin'], preload: false });
const serif = Fraunces({ subsets: ['latin'], preload: false });
const hand = Caveat({ subsets: ['latin'], preload: false });
const mono = Space_Mono({ subsets: ['latin'], weight: ['400', '700'], preload: false });

export const profileFontClasses: Record<FontId, string> = {
  pixel: 'font-pixel-hackers',
  clean: clean.className,
  rounded: rounded.className,
  serif: serif.className,
  hand: hand.className,
  mono: mono.className
};

const plainSizes = { name: 'text-5xl sm:text-[4rem]', picker: 'text-lg', heading: 'text-xl' };

export const profileFontSizes: Record<FontId, typeof plainSizes> = {
  pixel: plainSizes,
  clean: plainSizes,
  rounded: plainSizes,
  serif: plainSizes,
  // caveat draws small, so it is set larger to match the others
  hand: { name: 'text-[3.9rem] sm:text-[5.2rem]', picker: 'text-2xl', heading: 'text-[1.625rem]' },
  mono: plainSizes
};
