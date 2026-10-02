"use client";

import { useEffect, useState } from "react";

/**
 * One key per page path, so answering on /me doesn't suppress the prompt on
 * /. Set only after the server accepts (2xx) — a failed or rate-limited
 * request must stay answerable.
 */
function keyFor(page: string): string {
  return `embassy:feedback:${page}`;
}

export default function Feedback() {
  const [submitted, setSubmitted] = useState(false);
  // Which button is in flight (true | false | null). A single boolean would flip
  // both labels to "Sending..." at once.
  const [sending, setSending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Mirror the server's 30-day "already submitted" marker locally, or the prompt
  // comes back on every reload and the second click always hits the 409 path.
  useEffect(() => {
    // Read localStorage after first paint to keep it off the synchronous render path.
    const raf = requestAnimationFrame(() => {
      try {
        if (window.localStorage.getItem(keyFor(window.location.pathname))) {
          setSubmitted(true);
        }
      } catch {
        // Storage blocked (private mode): fall back to prompting each visit.
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  function markDone() {
    try {
      window.localStorage.setItem(keyFor(window.location.pathname), "1");
    } catch {
      // Non-fatal: `submitted` still hides the prompt for this page view.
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

      // 409 = the server already has a submission from this client (other tab, or
      // localStorage cleared). Not actionable, so treat it as done.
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
      // Allow a retry: nothing was recorded server-side or locally.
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
            {/* Only the clicked button shows "Sending...". */}
            <button
              onClick={() => handleFeedback(true)}
              disabled={sending !== null}
              aria-busy={sending === true}
              className="govuk-button govuk-button--small"
            >
              {sending === true ? "Sending..." : "Yes"}
            </button>
            <button
              onClick={() => handleFeedback(false)}
              disabled={sending !== null}
              aria-busy={sending === false}
              className="govuk-button govuk-button--secondary govuk-button--small"
            >
              {sending === false ? "Sending..." : "No"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
