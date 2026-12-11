import type { WrappedStats } from "../wrappedStats";

export type SlideProps = {
  stats: WrappedStats;
  shareUrl: string | null;
  onReplay: () => void;
};
