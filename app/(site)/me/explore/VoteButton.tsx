"use client";

import { useRef, useState } from "react";
import { tagPlainClass } from "../cardFinish";
import { setProjectVote } from "./actions";
import VoteArrow from "./VoteArrow";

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
        className="group/vote -mx-3 -my-4 flex cursor-pointer px-3 py-3 tabular-nums focus-visible:outline-none"
      >
        {/* the ring sits on what can be seen, not on the larger tap area */}
        <span
          className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors group-focus-visible/vote:outline-2 group-focus-visible/vote:outline-govuk-blue group-focus-visible/vote:outline-solid group-focus-visible/vote:outline-offset-2 ${state.voted ? "border-current bg-govuk-green-dark/10 text-govuk-green-dark" : "border-black/15 group-hover/vote:border-black/40 dark:border-white/15 dark:group-hover/vote:border-white/40"}`}
        >
          <span className="transition-transform duration-150 group-hover/vote:-translate-y-0.5 group-active/vote:translate-y-0 motion-reduce:transform-none">
            <VoteArrow voted={state.voted} />
          </span>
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
