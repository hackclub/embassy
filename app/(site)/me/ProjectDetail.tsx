"use client";

import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CollaboratorsPanel from "./CollaboratorsPanel";
import ProjectForm from "./ProjectForm";
import ReshipConsent from "./ReshipConsent";
import ReshipFields from "./ReshipFields";
import { useReshipEdits, type ReshipDefaults } from "./useReshipEdits";
import type { ProjectCardData } from "./ProjectCard";
import { useShipProject } from "./useShipProject";
import ThumbnailBand from "./ThumbnailBand";
import ZineDrop from "./ZineDrop";
import ZineRateHint from "./ZineRateHint";
import { formatSeconds } from "./journal/formatSeconds";
import { deleteProjectAction } from "@/app/actions/me";
import { makerReviewStage } from "@/lib/makerReviewStage";
import { useToast } from "@/components/console/toaster";
import { slickPanelClass as panelClass } from "./cardFinish";
import "./projectSheet.css";

const statusCopy: Record<string, string> = {
  SUBMITTED: "in review",
  FRAUD_REVIEW: "in review",
  ACCEPTED: "approved",
  REJECTED: "changes requested",
};

export default function ProjectDetail({
  project,
  submissionsOpen,
  missingHcaDetails = false,
  journalOnly = false,
  embassyJournalSeconds = null,
  projectHasApprovedShip = false,
  viewerHasApprovedShip = false,
  permanentlyRejected = false,
  permanentlyRejectedReason = null,
  ariPhase = null,
  reship = null,
  readOnly = false,
  earlierNotes,
}: {
  project: ProjectCardData;
  submissionsOpen: boolean;
  missingHcaDetails?: boolean;
  journalOnly?: boolean;
  embassyJournalSeconds?: number | null;
  projectHasApprovedShip?: boolean;
  viewerHasApprovedShip?: boolean;
  permanentlyRejected?: boolean;
  permanentlyRejectedReason?: string | null;
  ariPhase?: string | null;
  reship?: ReshipDefaults | null;
  readOnly?: boolean;
  earlierNotes?: ReactNode;
}) {
  const router = useRouter();
  const ship = useShipProject(project.id);
  const edits = useReshipEdits(project.id, reship);
  const { toast } = useToast();
  const [thumbnailUrl, setThumbnailUrl] = useState(project.thumbnailUrl);
  const [zineUrl, setZineUrl] = useState(project.zineUrl);
  const [savedZineUrl, setSavedZineUrl] = useState(project.zineUrl);
  if (savedZineUrl !== project.zineUrl) {
    setSavedZineUrl(project.zineUrl);
    setZineUrl(project.zineUrl);
  }
  const sheetRef = useRef<HTMLDivElement>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const inReview =
    project.submissionStatus === "SUBMITTED" ||
    project.submissionStatus === "FRAUD_REVIEW";
  const approved = project.submissionStatus === "ACCEPTED";
  const locked =
    readOnly ||
    inReview ||
    approved ||
    projectHasApprovedShip ||
    permanentlyRejected;
  // an approved project opens again only for someone with their own approved ship
  const canShip =
    !readOnly &&
    submissionsOpen &&
    !permanentlyRejected &&
    !inReview &&
    (!approved || viewerHasApprovedShip);
  const shipsAgain = canShip && viewerHasApprovedShip;
  const editsWithShip = locked && shipsAgain && reship !== null;
  const reviewStage = inReview ? makerReviewStage(ariPhase) : null;
  const status = project.submissionStatus
    ? (reviewStage?.label ?? statusCopy[project.submissionStatus])
    : null;
  const inReviewNotice = `This project is ${status ?? "in review"}, so it can't be edited right now.`;

  async function shipIt() {
    const result = await ship.submit(editsWithShip ? edits.addTo : undefined);
    if (result.error) {
      toast({
        title: "Couldn't ship",
        description: result.error,
        tone: "danger",
      });
      return;
    }
    edits.clear();
    toast({
      title: "Shipped",
      description: missingHcaDetails
        ? `${result.ok ?? ""} Add your address and birthday from Hack Club Auth so it can be paid out.`.trim()
        : result.ok,
    });
    router.refresh();
  }

  return (
    <>
      {readOnly && (
        <p
          role="status"
          className="mt-3 rounded-xl bg-black/[0.04] px-4 py-3 text-sm dark:bg-white/[0.05]"
        >
          Viewing as superadmin, read only
        </p>
      )}
      <div className="mb-6 mt-3 flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-pixel-hackers text-4xl leading-[0.95] text-govuk-black sm:text-5xl">
          {project.title}
        </h1>
        {canShip && (
          <div className="flex flex-wrap items-end gap-3 sm:justify-end">
            {embassyJournalSeconds !== null && (
              <p className="flex flex-col gap-1 text-xs text-govuk-text-muted">
                time from your journal
                <span className="text-sm tabular-nums text-govuk-black">
                  {formatSeconds(embassyJournalSeconds)}
                </span>
              </p>
            )}
            {journalOnly && embassyJournalSeconds === null && (
              <label className="flex flex-col gap-1 text-xs text-govuk-text-muted">
                hours from your journal
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.25}
                  placeholder="6.5"
                  value={ship.journalHours}
                  onChange={(event) => ship.setJournalHours(event.target.value)}
                  className="w-28 rounded-xl border border-black/15 bg-transparent px-3 py-2.5 text-sm text-govuk-black dark:border-white/20"
                />
              </label>
            )}
            {shipsAgain && (
              <ReshipConsent
                checked={ship.progressAttested}
                onChange={ship.setProgressAttested}
              />
            )}
            <button
              type="button"
              data-guide="ship"
              onClick={shipIt}
              disabled={ship.pending || (shipsAgain && !ship.progressAttested)}
              className="rounded-xl bg-strong px-5 py-3 font-polysans text-sm font-medium text-on-strong shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:opacity-50"
            >
              {ship.pending
                ? "Shipping…"
                : shipsAgain
                  ? "Ship again"
                  : "Ship it"}
            </button>
            <p className="basis-full text-xs text-govuk-text-muted sm:text-right">
              Shipped projects show in Explore.
            </p>
          </div>
        )}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section
          aria-label="Project details"
          className={panelClass}
        >
          <div className="overflow-hidden rounded-t-[inherit]">
            <ThumbnailBand
              url={editsWithShip ? edits.thumbnailUrl : thumbnailUrl}
              editable={!locked || editsWithShip}
              onChange={(url) => {
                if (editsWithShip) {
                  edits.setThumbnailUrl(url);
                  return;
                }
                // render the hidden field first so the save carries the new url
                flushSync(() => setThumbnailUrl(url));
                sheetRef.current?.querySelector("form")?.requestSubmit();
              }}
            />
          </div>
          <div ref={sheetRef} className="project-sheet p-5 sm:p-7">
            {permanentlyRejected && (
              <p
                role="alert"
                className="mb-5 rounded-xl bg-govuk-red/10 px-4 py-3 text-sm text-govuk-red"
              >
                This project was permanently rejected and can&apos;t be shipped
                again.
                {permanentlyRejectedReason
                  ? ` ${permanentlyRejectedReason}`
                  : ""}
              </p>
            )}
            {project.reviewReason && !permanentlyRejected && (
              <p className="mb-5 rounded-xl bg-black/[0.04] px-4 py-3 text-sm dark:bg-white/[0.05]">
                {project.reviewReason}
              </p>
            )}
            {earlierNotes}
            {locked ? (
              <div className="space-y-3">
                <p className="text-sm text-govuk-text-muted">
                  {readOnly
                    ? "Its details are read only."
                    : permanentlyRejected
                      ? "Its details are locked."
                      : inReview || !projectHasApprovedShip
                        ? reviewStage
                          ? `${reviewStage.detail} ${inReviewNotice}`
                          : inReviewNotice
                        : shipsAgain
                          ? "Kept building? Update these, then ship again. You're paid for the new hours only."
                          : "This project has an approved ship, so its details are locked."}
                </p>
                {(project.description ?? project.github?.description) && (
                  <p>{project.description ?? project.github?.description}</p>
                )}
                {editsWithShip && (
                  <div className="pt-3">
                    <ReshipFields
                      edits={edits}
                      projectTitle={project.title}
                      hardware={project.track === "hardware"}
                    />
                  </div>
                )}
              </div>
            ) : (
              <ProjectForm
                projectId={project.id}
                modern
                defaultValues={{
                  title: project.title,
                  description: project.description ?? undefined,
                  githubUrl: project.githubUrl ?? undefined,
                  demoUrl: project.demoUrl ?? undefined,
                  journalUrl: project.journalUrl ?? undefined,
                  hackatimeProjects: project.hackatimeProjects,
                  aiDeclaration: project.aiDeclaration ?? undefined,
                  thumbnailUrl: project.thumbnailUrl,
                  track: project.track,
                }}
                thumbnailUrl={thumbnailUrl}
                zineUrl={zineUrl === project.zineUrl ? undefined : zineUrl}
                onSuccess={() => router.refresh()}
              />
            )}
            {project.viewerIsOwner && !locked && !readOnly && (
              <form
                className="mt-6 border-t border-black/10 pt-4 dark:border-white/10"
                action={async (formData) => {
                  if (!window.confirm(`Delete "${project.title}"?`)) return;
                  setDeleteError(null);
                  const result = await deleteProjectAction(formData);
                  if (result?.error) {
                    setDeleteError(result.error);
                    return;
                  }
                  router.push("/me/projects");
                }}
              >
                <input type="hidden" name="projectId" value={project.id} />
                <button
                  type="submit"
                  className="text-sm text-govuk-red underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
                >
                  Delete project
                </button>
                {deleteError && (
                  <p
                    role="alert"
                    className="mt-2 text-sm font-bold text-govuk-red"
                  >
                    {deleteError}
                  </p>
                )}
              </form>
            )}
          </div>
        </section>

        <div className="flex flex-col gap-6 lg:sticky lg:top-24">
          {project.track === "hardware" && !readOnly && (
            <Link
              href={`/me/journal/${project.id}`}
              className={`${panelClass} block p-6 transition-opacity hover:opacity-85 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue`}
            >
              <span className="font-pixel-hackers text-lg">Journal</span>
              <span className="mt-1 block text-sm text-govuk-text-muted">
                Record every build session with Lapse and a short entry.
              </span>
            </Link>
          )}
          <ZineRateHint
            hasZine={Boolean(zineUrl)}
            approved={project.submissionStatus === "ACCEPTED"}
            zineBonus={Boolean(project.zineBonus)}
          />
          <ZineDrop
            url={zineUrl}
            projectId={project.id}
            editable={!locked}
            onRemoved={() => setZineUrl(null)}
            onChange={(url) => {
              flushSync(() => setZineUrl(url));
              sheetRef.current?.querySelector("form")?.requestSubmit();
            }}
          />
          <aside aria-label="Team" className={`${panelClass} p-6`}>
            <div className="project-sheet">
              <CollaboratorsPanel
                projectId={project.id}
                members={project.members ?? []}
                viewerIsOwner={Boolean(project.viewerIsOwner)}
                readOnly={readOnly}
              />
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
