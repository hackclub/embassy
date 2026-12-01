import {
  MetalFinish,
  cardClass,
  ordersMetal,
  pillClass,
} from "@/app/(site)/me/cardFinish";

type RewardCardProps = {
  title: string;
  note?: string | null;
  status: string;
};

export default function RewardCard({ title, note, status }: RewardCardProps) {
  return (
    <article className={`${cardClass} flex items-center justify-between gap-4`}>
      <MetalFinish layers={ordersMetal} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="font-pixel-hackers text-xl leading-tight">{title}</h2>
        {note ? (
          <p className="font-inconsolata text-sm text-govuk-text-muted">
            {note}
          </p>
        ) : null}
      </div>
      <span className={`${pillClass} shrink-0 uppercase tracking-[0.08em]`}>
        {status}
      </span>
    </article>
  );
}
