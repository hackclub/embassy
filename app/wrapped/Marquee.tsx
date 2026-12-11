import { range } from "./wrappedFormat";

export default function Marquee({
  text,
  className = "",
  reverse = false,
  seconds = 18
}: {
  text: string;
  className?: string;
  reverse?: boolean;
  seconds?: number;
}) {
  return (
    <div aria-hidden="true" className={`overflow-hidden whitespace-nowrap ${className}`}>
      <div
        className="wrapped-marquee flex w-max"
        style={{ animationDuration: `${seconds}s`, animationDirection: reverse ? "reverse" : "normal" }}
      >
        {range(2).map((copy) => (
          <span key={copy} className="flex shrink-0">
            {range(6).map((position) => (
              <span key={position} className="px-[0.35em]">
                {text}
              </span>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}
