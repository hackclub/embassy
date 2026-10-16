"use client";

export function SubmitError({
  error,
  code,
  onFixHackatime,
  onEditProject,
}: {
  error: string;
  code?: string;
  onFixHackatime?: () => void;
  onEditProject?: () => void;
}) {
  const showFix =
    (code === "hackatime-missing" || code === "hackatime-archived") &&
    onFixHackatime;
  const fixProject = onEditProject ?? onFixHackatime;
  const needsHackatimeLink =
    /Link your Hackatime account|Hackatime link has expired|Re-link Hackatime/i.test(
      error,
    );
  const needsProjectFields =
    /Add .* before submitting|Complete your project/i.test(error) &&
    Boolean(fixProject);
  return (
    <div role="alert">
      <p>{error}</p>
      {showFix ? (
        <button type="button" onClick={onFixHackatime}>
          Fix Hackatime link
        </button>
      ) : null}
      {!showFix && needsHackatimeLink ? (
        <a href="/api/hackatime/authorize">Link Hackatime</a>
      ) : null}
      {!showFix && !needsHackatimeLink && needsProjectFields ? (
        <button type="button" onClick={fixProject}>
          Fill in missing details
        </button>
      ) : null}
    </div>
  );
}
