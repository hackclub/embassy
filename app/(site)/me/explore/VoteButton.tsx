"use client";

import { useRef, useState } from "react";
import { tagPlainClass, tagSolidClass } from "../cardFinish";
import { setProjectVote } from "./actions";

export default function VoteButton({
  projectId,
  title,
  initialVoted,
  initialVotes,
}: {
  projectId: string;
  title: string;
  initialVoted: boolean;
  initialVotes: number;
}) {
  const [state, setState] = useState({ voted: initialVoted, votes: initialVotes });
  const [message, setMessage] = useState<string | null>(null);
  const pendingRef = useRef(false);

  async function toggle() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    const previous = state;
    const voted = !previous.voted;
    setState({ voted, votes: Math.max(0, previous.votes + (voted ? 1 : -1)) });
    setMessage(null);
    try {
      const result = await setProjectVote(projectId, voted);
      if (result.ok) {
        setState({ voted: result.voted, votes: result.votes });
      } else {
        setState(previous);
        setMessage(result.message);
      }
    } catch {
      setState(previous);
      setMessage("not saved, try again");
    } finally {
      pendingRef.current = false;
    }
  }

  return (
    <span className="relative z-10 flex shrink-0">
      {/* the negative margin gives a larger tap area without moving the footer */}
      <button
        type="button"
        onClick={toggle}
        aria-pressed={state.voted}
        aria-label={`upvote ${title}, ${state.votes} ${state.votes === 1 ? "upvote" : "upvotes"}`}
        className="group/vote -mx-3 -my-3 cursor-pointer px-3 py-3 tabular-nums focus-visible:outline-none"
      >
        {/* the ring sits on what can be seen, not on the larger tap area */}
        <span
          className={`-mx-1.5 rounded px-1.5 py-0.5 group-focus-visible/vote:outline-2 group-focus-visible/vote:outline-govuk-blue group-focus-visible/vote:outline-solid group-focus-visible/vote:outline-offset-2 ${state.voted ? `font-bold ${tagSolidClass}` : ""}`}
        >
          <span aria-hidden="true">⇧ </span>
          {state.votes}
        </span>
      </button>
      {message && (
        <span
          role="alert"
          className={`absolute right-0 bottom-full mb-1 w-max max-w-48 rounded-md px-2 py-1 ${tagPlainClass}`}
        >
          {message}
        </span>
      )}
    </span>
  );
}
