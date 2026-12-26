"use client";

import { useId } from "react";
import HackatimeProjectPicker from "./HackatimeProjectPicker";
import type { useReshipEdits } from "./useReshipEdits";

export default function ReshipFields({
  edits,
  projectTitle,
  hardware,
}: {
  edits: ReturnType<typeof useReshipEdits>;
  projectTitle: string;
  hardware: boolean;
}) {
  const demoId = useId();
  return (
    <div className="gl-form flex flex-col">
      <HackatimeProjectPicker
        modern
        optional={hardware}
        projectTitle={projectTitle}
        selected={edits.hackatimeProjects}
        locked={edits.lockedProjects}
        onChange={edits.setHackatimeProjects}
        onLink={() => {}}
        labelClass="gl-label"
        inputClass="gl-input"
        hintClass="gl-hint"
      />
      <div className="gl-field">
        <label htmlFor={demoId} className="gl-label">
          Demo URL {hardware && <span>(optional for hardware)</span>}
        </label>
        <input
          id={demoId}
          type="url"
          value={edits.demoUrl}
          onChange={(event) => edits.setDemoUrl(event.target.value)}
          placeholder="https://your-project.demo.dev"
          className="gl-input"
        />
      </div>
    </div>
  );
}
