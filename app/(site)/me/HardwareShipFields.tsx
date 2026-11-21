"use client";

import { journalUrlHint } from "@/lib/journal-url";

interface HardwareShipFieldsProps {
  projectId: string;
  askJournalUrl: boolean;
  hoursRequired: boolean;
  journalUrl: string;
  onJournalUrlChange: (value: string) => void;
  journalHours: string;
  onJournalHoursChange: (value: string) => void;
}

export default function HardwareShipFields({
  projectId,
  askJournalUrl,
  hoursRequired,
  journalUrl,
  onJournalUrlChange,
  journalHours,
  onJournalHoursChange,
}: HardwareShipFieldsProps) {
  return (
    <>
      {askJournalUrl && (
        <div className="submit-field">
          <label htmlFor={`ship-journal-${projectId}`} className="submit-label">
            Journal URL
          </label>
          <p id={`ship-journal-hint-${projectId}`} className="submit-hint">
            {journalUrlHint}
          </p>
          <input
            id={`ship-journal-${projectId}`}
            type="url"
            value={journalUrl}
            onChange={(event) => onJournalUrlChange(event.target.value)}
            aria-describedby={`ship-journal-hint-${projectId}`}
            className="submit-input"
          />
        </div>
      )}
      <div className="submit-field">
        <label htmlFor={`ship-journal-hours-${projectId}`} className="submit-label">
          Hours from your journal
        </label>
        <p id={`ship-journal-hours-hint-${projectId}`} className="submit-hint">
          {hoursRequired
            ? "Add up the time logged in your journal.md, for example 6.5. Your reviewer checks it against the journal."
            : "Only the time Hackatime did not track, for example 6.5. Your reviewer checks it against your journal.md."}
        </p>
        <input
          id={`ship-journal-hours-${projectId}`}
          type="number"
          inputMode="decimal"
          min={0}
          step={0.25}
          value={journalHours}
          onChange={(event) => onJournalHoursChange(event.target.value)}
          aria-describedby={`ship-journal-hours-hint-${projectId}`}
          className="submit-input submit-input--short"
        />
      </div>
    </>
  );
}
