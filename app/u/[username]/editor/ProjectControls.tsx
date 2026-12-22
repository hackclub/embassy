import { setProjectHiddenAction } from '@/app/actions/profile';
import FunTagReroll from '@/app/(site)/me/profile/FunTagReroll';
import { buttonClass, headingClass } from './controls';
import type { OwnerData } from './draft';

// these two save at once, unlike the rest of the panel
export default function ProjectControls({ owner }: { owner: OwnerData }) {
  return (
    <>
      <h3 className={headingClass}>Projects on your page</h3>
      {owner.projects.length === 0 ? (
        <p className="text-sm">Ship a project and it shows up here.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {owner.projects.map((project) => (
            <li key={project.id}>
              <form action={setProjectHiddenAction} className="flex items-center gap-2">
                <input type="hidden" name="projectId" value={project.id} />
                <input type="hidden" name="hidden" value={String(!project.hidden)} />
                <span className="min-w-0 flex-1 truncate text-sm">{project.title}</span>
                <button
                  type="submit"
                  aria-label={`${project.hidden ? 'Show' : 'Hide'} ${project.title}`}
                  className={buttonClass}
                >
                  {project.hidden ? 'Hidden' : 'Shown'}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3">
        <FunTagReroll funTag={owner.funTag} canReroll={owner.canReroll} />
      </div>
    </>
  );
}
