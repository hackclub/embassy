"use client";

import { useState } from "react";
import {
  submitProjectAction,
  type SubmitFormState,
} from "@/app/actions/submissions";

const offlineError = "Couldn't submit. Check your connection and try again.";

export function useShipProject(projectId: string) {
  const [pending, setPending] = useState(false);
  const [journalHours, setJournalHours] = useState("");
  const [progressAttested, setProgressAttested] = useState(false);

  async function submit(
    addTo?: (formData: FormData) => void,
  ): Promise<NonNullable<SubmitFormState>> {
    setPending(true);
    try {
      const formData = new FormData();
      formData.set("projectId", projectId);
      const hours = journalHours.trim();
      if (hours) formData.set("journalHours", hours);
      if (progressAttested) formData.set("progressAttested", "true");
      addTo?.(formData);
      return (await submitProjectAction(undefined, formData)) ?? {};
    } catch {
      return { error: offlineError };
    } finally {
      setPending(false);
    }
  }

  return {
    pending,
    journalHours,
    setJournalHours,
    progressAttested,
    setProgressAttested,
    submit,
  };
}
