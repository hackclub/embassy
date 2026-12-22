import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import type { PublicProject } from '@/lib/profile/publicProfile';
import ProjectPicture from './ProjectPicture';
import { panelClass } from './surfaces';

const linkClass = `inline-flex min-h-8 items-center font-medium underline decoration-black/25 underline-offset-4 hover:decoration-current dark:decoration-white/30 ${slickFocusClass}`;

export default function ProjectCard({ project }: { project: PublicProject }) {
  const { codeUrl, demoUrl, name, pictureUrl } = project;
  return (
    <article className={`${panelClass} min-w-0 overflow-hidden`}>
      <div className="aspect-[16/10] border-b border-black/10 dark:border-white/10">
        <ProjectPicture url={pictureUrl} name={name} />
      </div>
      <div className="flex items-center gap-4 px-4 py-2.5 text-sm">
        <h3 className="min-w-0 flex-1 truncate text-base font-bold">{name}</h3>
        {demoUrl ? (
          <a
            href={demoUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={linkClass}
          >
            Demo<span className="sr-only"> of {name}</span>
          </a>
        ) : null}
        {codeUrl ? (
          <a
            href={codeUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={linkClass}
          >
            Code<span className="sr-only"> for {name}</span>
          </a>
        ) : null}
      </div>
    </article>
  );
}
