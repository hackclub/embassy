"use client";

import { CodeIcon, CpuIcon } from "lucide-react";
import type { ProjectTrack } from "@/lib/project-track";

const trackOptions: {
  value: ProjectTrack;
  label: string;
  hint: string;
  Icon: typeof CodeIcon;
}[] = [
  { value: "software", label: "Software", hint: "apps, sites, games", Icon: CodeIcon },
  { value: "hardware", label: "Hardware", hint: "circuits, PCBs, builds", Icon: CpuIcon },
];

export default function TrackToggle({
  name,
  value,
  onChange,
  modern,
  labelClass,
}: {
  name: string;
  value: ProjectTrack;
  onChange: (track: ProjectTrack) => void;
  modern: boolean;
  labelClass: string;
}) {
  const selectedIndex = Math.max(
    0,
    trackOptions.findIndex((option) => option.value === value),
  );
  const shell = modern
    ? "border-[rgba(255,251,241,0.1)] bg-[#17171b]"
    : "border-govuk-grey-2 bg-govuk-grey-1";
  const thumb = modern
    ? "border-[rgba(255,251,241,0.22)] bg-[#2a2a31] shadow-[0_1px_0_rgba(255,255,255,0.06)_inset,0_4px_12px_-4px_rgba(0,0,0,0.6)]"
    : "border-govuk-black bg-white shadow-[0_2px_0_0_var(--govuk-black)]";
  const idle = modern ? "text-[rgba(255,251,241,0.55)]" : "text-govuk-grey-4";
  const active = modern ? "text-[rgba(255,251,241,0.95)]" : "text-govuk-black";

  return (
    <fieldset>
      <legend className={labelClass}>Project type</legend>
      <div
        className={`relative mt-1.5 grid grid-cols-2 gap-1 rounded-md border p-1 ${shell}`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-1 left-1 top-1 w-[calc(50%-0.375rem)] rounded-[4px] border transition-transform duration-200 ease-out motion-reduce:transition-none ${thumb}`}
          style={{ transform: `translateX(calc(${selectedIndex * 100}% + ${selectedIndex * 0.25}rem))` }}
        />
        {trackOptions.map(({ value: optionValue, label, hint, Icon }) => {
          const checked = optionValue === value;
          return (
            <label
              key={optionValue}
              className={`relative z-10 flex cursor-pointer items-center gap-2.5 rounded-[4px] px-3 py-2.5 font-polysans transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-govuk-blue ${checked ? active : idle}`}
            >
              <input
                type="radio"
                name={name}
                value={optionValue}
                checked={checked}
                onChange={() => onChange(optionValue)}
                className="sr-only"
              />
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-tight">{label}</span>
                <span className="block truncate font-inconsolata text-[11px] leading-tight opacity-70">
                  {hint}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
