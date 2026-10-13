"use client";

export function SubmitError({
  error,
  code,
  onFixHackatime,
}: {
  error: string;
  code?: string;
  onFixHackatime?: () => void;
}) {
  const showFix = code === "hackatime-missing" && onFixHackatime;
  return (
    <div role="alert">
      <p>{error}</p>
      {showFix ? (
        <button type="button" onClick={onFixHackatime}>
          Fix Hackatime link
        </button>
      ) : null}
    </div>
  );
}
