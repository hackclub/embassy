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
        <div className="gl-field">
          <label htmlFor={`ship-journal-${projectId}`} className="gl-label">
            Journal URL
          </label>
          <input
            id={`ship-journal-${projectId}`}
            type="url"
            value={journalUrl}
            onChange={(event) => onJournalUrlChange(event.target.value)}
            placeholder="https://github.com/you/your-project/blob/main/journal.md"
            className="gl-input"
          />
          <p className="gl-hint">{journalUrlHint}</p>
        </div>
      )}
      <div className="gl-field">
        <label htmlFor={`ship-journal-hours-${projectId}`} className="gl-label">
          Hours from your journal
          {!hoursRequired && (
            <span className="font-normal opacity-60"> (only time Hackatime didn&apos;t track)</span>
          )}
        </label>
        <input
          id={`ship-journal-hours-${projectId}`}
          type="number"
          inputMode="decimal"
          min={0}
          step={0.25}
          value={journalHours}
          onChange={(event) => onJournalHoursChange(event.target.value)}
          placeholder="e.g. 6.5"
          className="gl-input"
        />
        <p className="gl-hint">
          Add up the time logged in your journal.md. We read the journal when you submit, and your
          reviewer checks these hours against it.
        </p>
      </div>
    </>
  );
}
