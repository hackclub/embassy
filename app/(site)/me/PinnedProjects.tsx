export type PinnedProjectView = {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  makerName: string | null;
};

const linkClasses =
  "font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-blue underline underline-offset-2 hover:text-govuk-blue-hover";

export default function PinnedProjects({
  projects,
}: {
  projects: PinnedProjectView[];
}) {
  if (projects.length === 0) return null;

  return (
    <section aria-label="Pinned projects" className="mt-2">
      <h2 className="mb-5 font-pixel-hackers text-3xl leading-none text-govuk-black sm:text-4xl">
        Pinned projects
      </h2>
      <ul role="list" className="grid min-w-0 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => (
          <li
            key={project.id}
            className="flex min-w-0 flex-col border border-govuk-grey-2 bg-white"
          >
            {project.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={project.thumbnailUrl}
                alt=""
                loading="lazy"
                className="aspect-video w-full border-b border-govuk-grey-2 object-cover"
              />
            )}
            <div className="flex flex-1 flex-col gap-2 p-4">
              <h3 className="break-words text-lg font-bold leading-tight text-govuk-black">
                {project.title}
              </h3>
              <p className="font-inconsolata text-xs uppercase tracking-wide text-govuk-grey-4">
                by {project.makerName ?? "a maker"}
              </p>
              {project.description && (
                <p className="line-clamp-4 break-words text-sm text-govuk-black">
                  {project.description}
                </p>
              )}
              {(project.demoUrl || project.githubUrl) && (
                <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-2">
                  {project.demoUrl && (
                    <a
                      href={project.demoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={linkClasses}
                    >
                      Demo
                    </a>
                  )}
                  {project.githubUrl && (
                    <a
                      href={project.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={linkClasses}
                    >
                      Code
                    </a>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
