import {
  asideMetal,
  guidesMetal,
  notificationMetal,
  passportMetal,
  projectsMetal,
  streakMetal,
  type Metal
} from '@/app/(site)/me/cardFinish';
import type { Accent } from '@/lib/profile/customise';

export const accentMetals: Record<Accent, Metal> = {
  violet: asideMetal,
  pink: guidesMetal,
  blue: passportMetal,
  green: notificationMetal,
  orange: streakMetal,
  red: projectsMetal
};

export const accentSwatches: Record<Accent, string> = {
  violet: 'bg-[#c6b7ee] dark:bg-[#372b52]',
  pink: 'bg-[#f0a8cb] dark:bg-[#4d2b3f]',
  blue: 'bg-[#a9c1ea] dark:bg-[#27395c]',
  green: 'bg-[#a6dcc3] dark:bg-[#1f4535]',
  orange: 'bg-[#f3c58f] dark:bg-[#4d3921]',
  red: 'bg-[#f0a1a1] dark:bg-[#4f2524]'
};

// banner colours, dark to light, the last two warm against the accent
export const accentRamps: Record<Accent, readonly string[]> = {
  violet: ['#140f2e', '#2c1f5c', '#5b3f9e', '#a35cb4', '#f08aa0', '#ffd08a', '#fff1c9'],
  pink: ['#240b23', '#531c48', '#8f2f6b', '#d4528a', '#ff8f8a', '#ffc99a', '#fff0d8'],
  blue: ['#0a1230', '#152a63', '#1f4fa0', '#2f86c9', '#56c4d6', '#a8ecd9', '#f0fff4'],
  green: ['#08201c', '#0f3d30', '#1d6647', '#37975a', '#7cc562', '#d6e878', '#fbffd6'],
  orange: ['#22100c', '#4d1f16', '#8c3418', '#cc5b1b', '#f28f2c', '#ffc95c', '#fff3bd'],
  red: ['#210a14', '#4b1026', '#85182f', '#c22c34', '#ee5a3c', '#ffa25e', '#ffe6c2']
};
