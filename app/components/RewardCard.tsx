type RewardCardProps = {
  title: string;
  note?: string | null;
  status: string;
};

export default function RewardCard({ title, note, status }: RewardCardProps) {
  return (
    <article className="flex min-h-[98px] w-full items-center justify-between gap-4 rounded-[18px] border-2 border-[#c6c5d3] bg-[#fafafb] px-6">
      <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <h2 className="font-pixel-hackers text-[24px] leading-snug font-normal text-[#171717]">
          {title}
        </h2>
        {note ? (
          <p className="font-inconsolata text-[20px] leading-[32.5px] font-semibold text-[#85848f]">
            {note}
          </p>
        ) : null}
      </div>
      <span className="shrink-0 rounded-[6px] border-2 border-[#c6c5d3] bg-white px-[11px] py-[5px] font-pixel-hackers text-[16px] font-normal text-[#222222] dark:text-white">
        {status}
      </span>
    </article>
  );
}
