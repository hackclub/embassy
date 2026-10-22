"use client";

import { useEffect, useState } from "react";
import PendingLabel from "@/app/(site)/me/PendingLabel";

function keyFor(page: string): string {
  return `embassy:feedback:${page}`;
}

export default function Feedback() {
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem(keyFor(window.location.pathname))) {
          setSubmitted(true);
        }
      } catch {
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  function markDone() {
    try {
      window.localStorage.setItem(keyFor(window.location.pathname), "1");
    } catch {
    }
  }

  async function handleFeedback(useful: boolean) {
    if (submitted || sending !== null) return;
    setSending(useful);
    setError(null);

    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ useful, page: window.location.pathname }),
      });

      if (res.status === 409) {
        markDone();
        setSubmitted(true);
        return;
      }

      if (!res.ok) throw new Error("Failed to submit");

      markDone();
      setSubmitted(true);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSending(null);
    }
  }

  return (
    <div className="govuk-feedback">
      <p className="text-base font-bold text-govuk-black">
        Is this page useful?
      </p>
      {submitted ? (
        <p className="mt-2 text-sm text-govuk-grey-4">
          Thank you for your feedback.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-3">
          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <button
              onClick={() => handleFeedback(true)}
              disabled={sending !== null}
              aria-busy={sending === true}
              className="govuk-button govuk-button--small"
            >
              <PendingLabel pending={sending === true} label="Sending...">Yes</PendingLabel>
            </button>
            <button
              onClick={() => handleFeedback(false)}
              disabled={sending !== null}
              aria-busy={sending === false}
              className="govuk-button govuk-button--secondary govuk-button--small"
            >
              <PendingLabel pending={sending === false} label="Sending...">No</PendingLabel>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
