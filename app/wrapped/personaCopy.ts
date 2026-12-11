import type { WrappedPersona } from "./wrappedStats";

export const personaCopy: Record<WrappedPersona, { title: string; blurb: string }> = {
  shipper: {
    title: "the shipper",
    blurb: "you finish things. projects went out the door and reviewers said yes. keep shipping."
  },
  marathoner: {
    title: "the marathoner",
    blurb: "day after day you showed up. that streak is the real flex."
  },
  journaler: {
    title: "the journaler",
    blurb: "you wrote it all down. future you is going to love reading this."
  },
  shopper: {
    title: "the shopper",
    blurb: "you know what your stamps are for. the shop knows your name."
  },
  explorer: {
    title: "the explorer",
    blurb: "you looked around and got started. the best chapters are still ahead."
  }
};
