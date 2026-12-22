import { bioMaxLength, linkMaxLength } from '@/lib/profile/customise';
import { headingClass, inputClass } from './controls';
import type { Draft, OwnerData } from './draft';
import ProjectControls from './ProjectControls';

export default function AboutControls({
  draft,
  owner,
  onChange
}: {
  draft: Draft;
  owner: OwnerData;
  onChange: (part: Partial<Draft>) => void;
}) {
  return (
    <>
      <h3 className={headingClass}>About</h3>
      <textarea
        aria-label="Bio"
        rows={3}
        maxLength={bioMaxLength}
        value={draft.bio}
        onChange={(event) => onChange({ bio: event.target.value })}
        className={inputClass}
      />
      <p className="text-xs">Don&apos;t use your full name, or say where you live.</p>
      <div className="mt-2 flex flex-col gap-1.5">
        {draft.links.map((link, index) => (
          <input
            key={index}
            type="url"
            aria-label={`Link ${index + 1}`}
            placeholder="https://"
            maxLength={linkMaxLength}
            value={link}
            onChange={(event) =>
              onChange({
                links: draft.links.map((old, at) => (at === index ? event.target.value : old))
              })
            }
            className={inputClass}
          />
        ))}
      </div>
      <ProjectControls owner={owner} />
    </>
  );
}
