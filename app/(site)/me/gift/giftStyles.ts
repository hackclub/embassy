import { slickFocusClass, slickSolidClass } from "../cardFinish";

export const giftButtonClass = `min-h-12 w-full cursor-pointer rounded-xl border border-transparent px-4 text-base font-medium hover:opacity-85 disabled:cursor-default disabled:opacity-60 ${slickSolidClass} ${slickFocusClass}`;

export const giftQuietButtonClass = `inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-black/15 px-4 text-sm font-medium hover:bg-black/[0.04] disabled:cursor-default disabled:opacity-40 dark:border-white/20 dark:hover:bg-white/10 ${slickFocusClass}`;

export const giftFieldClass = `w-full rounded-xl border border-black/15 bg-transparent px-3 text-base dark:border-white/20 ${slickFocusClass}`;

export const giftErrorClass =
  "rounded-xl border border-red-600/40 bg-red-600/10 p-3 text-sm font-medium text-red-800 dark:text-red-300";

export const giftBadCodeText = "That code doesn't work. It may have been used or canceled.";

export const ownGiftText = "This is your own gift. Cancel it to get your stamps back.";
