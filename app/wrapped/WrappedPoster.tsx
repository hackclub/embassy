import { personaCopy } from "./personaCopy";
import { posterStats } from "./posterStats";
import { wrappedYear } from "./wrappedFormat";
import type { WrappedStats } from "./wrappedStats";

export default function WrappedPoster({ stats }: { stats: WrappedStats }) {
  const persona = personaCopy[stats.persona];
  const cells = posterStats(stats);
  return (
    <article className="mx-auto w-full max-w-[22rem] bg-[#CDF564] p-5 text-[#1A1A1A]">
      <div className="flex items-start justify-between gap-3">
        <h2 className="wrapped-display text-5xl leading-[0.95]">
          <span className="block">my {wrappedYear}</span>
          <span className="block">wrapped</span>
        </h2>
        {stats.topPercent !== null ? (
          <p className="wrapped-display grid size-20 shrink-0 place-items-center rounded-full bg-[#1E3264] text-center text-2xl leading-[0.9] text-[#CDF564]">
            <span>
              top
              <span className="block text-3xl">{stats.topPercent}%</span>
            </span>
          </p>
        ) : null}
      </div>
      <div className="mt-4 bg-[#F037A5] px-4 py-3">
        <p className="text-xs font-bold uppercase tracking-wider">maker persona</p>
        <p className="wrapped-display mt-1 text-5xl leading-[0.95]">{persona.title}</p>
      </div>
      {cells.length > 0 || stats.topProject ? (
        <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          {cells.map((cell) => (
            <li key={cell.label}>
              <p className="text-xs font-bold uppercase tracking-wider">{cell.label}</p>
              <p className="wrapped-display mt-1 text-5xl leading-[0.9] tabular-nums">{cell.value}</p>
            </li>
          ))}
          {stats.topProject ? (
            <li className="col-span-2 border-t-4 border-[#1A1A1A] pt-3">
              <p className="text-xs font-bold uppercase tracking-wider">top project</p>
              <p className="wrapped-display truncate text-3xl leading-[1]">{stats.topProject.title}</p>
            </li>
          ) : null}
        </ul>
      ) : null}
      <p className="mt-4 text-sm font-bold">made with Hack Club</p>
    </article>
  );
}
