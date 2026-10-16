"use client";

export function UnjournaledWarning({
  message,
  journaledLabel,
  unjournaledLabel,
  pending,
  onJournalFirst,
  onConfirm,
}: {
  message: string;
  journaledLabel: string;
  unjournaledLabel: string;
  pending: boolean;
  onJournalFirst: () => void;
  onConfirm: () => void;
}) {
  return (
    <div role="alert">
      <p>{message}</p>
      <p>
        Journaled {journaledLabel} · unjournaled {unjournaledLabel}
      </p>
      <button type="button" onClick={onJournalFirst}>
        Write a journal entry first
      </button>
      <button type="button" onClick={onConfirm} disabled={pending}>
        {pending ? "Submitting…" : "Submit with journaled time only"}
      </button>
    </div>
  );
}
