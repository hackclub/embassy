import Link from 'next/link';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import type { PublicProject } from '@/lib/profile/publicProfile';
import ProjectPicture from './ProjectPicture';
import { panelClass } from './surfaces';

const linkClass = `inline-flex min-h-8 items-center font-medium underline decoration-black/25 underline-offset-4 hover:decoration-current dark:decoration-white/30 ${slickFocusClass}`;

// the whole card opens the project, with Demo and Code above it
const coverLinkClass =
  'static after:absolute after:inset-0 after:rounded-2xl hover:opacity-70 focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-govuk-blue';

export default function ProjectCard({ project }: { project: PublicProject }) {
  const { codeUrl, demoUrl, name, pageUrl, pictureUrl } = project;
  return (
    <article className={`${panelClass} relative min-w-0 overflow-hidden`}>
      <div className="aspect-[16/10] border-b border-black/10 dark:border-white/10">
        <ProjectPicture url={pictureUrl} name={name} />
      </div>
      <div className="flex items-center gap-4 px-4 py-2.5 text-sm">
        <h3 className="static min-w-0 flex-1 truncate text-base font-bold">
          {pageUrl ? (
            <Link href={pageUrl} prefetch={false} rel="nofollow" className={coverLinkClass}>
              {name}
            </Link>
          ) : (
            name
          )}
        </h3>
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
