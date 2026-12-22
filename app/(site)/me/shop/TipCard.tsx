"use client";

import { useRef, useState, useTransition } from "react";
import { sendReviewerTip } from "@/app/actions/reviewerTip";
import { slickFocusClass, slickSolidClass } from "../cardFinish";
import { stamps } from "./stamps";

const quickPicks = [1, 2, 3];
const confirmAbove = 20;

const buttonClass = `min-h-11 cursor-pointer rounded-lg border px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 ${slickFocusClass}`;
const plainClass = "border-black/15 hover:bg-black/[0.04] dark:border-white/20 dark:hover:bg-white/10";
const solidClass = `border-transparent ${slickSolidClass}`;

export default function TipCard({
  balance,
  total,
  termsAccepted,
}: {
  balance: number;
  total: number;
  termsAccepted: boolean;
}) {
  const [typed, setTyped] = useState("1");
  const [givingAll, setGivingAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sentTotal, setSentTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // kept across retries so one tip never takes stamps twice
  const tipKey = useRef<string | null>(null);

  const amount = givingAll ? balance : Number(typed);
  const canGive = termsAccepted && balance > 0;
  const tooMany = canGive && amount > balance;
  const given = Math.max(total, sentTotal ?? 0);

  function pick(value: string, all = false) {
    setTyped(value);
    setGivingAll(all);
    setConfirming(false);
    setError(null);
  }

  function send() {
    const key = (tipKey.current ??= crypto.randomUUID());
    setError(null);
    startTransition(async () => {
      try {
        const result = await sendReviewerTip({ amount: String(amount), tipKey: key });
        if (result.ok) {
          tipKey.current = null;
          setSentTotal(result.total);
          pick("1");
        } else {
          setError(result.error);
          setConfirming(false);
        }
      } catch {
        setError("Something went wrong. Please try again.");
        setConfirming(false);
      }
    });
  }

  return (
    <section
      aria-labelledby="tipHeading"
      className="flex h-full flex-col gap-3 rounded-lg border border-black/10 bg-white/90 p-4 font-polysans text-govuk-black dark:border-white/10 dark:bg-[#1c1c1f]/90 dark:text-white"
    >
      <h2 id="tipHeading" className="font-pixel-hackers text-xl leading-tight">
        Tip the reviewers
      </h2>
      <p className="text-sm leading-snug text-govuk-text-muted dark:text-white/65">
        Give any stamps you have left to the people who review your projects. They share all of it.
      </p>

      {sentTotal !== null ? (
        <div role="status" className="flex flex-1 flex-col justify-center gap-3">
          <p className="font-bold">
            Thank you! You have given {given} {stamps(given)} in total.
          </p>
          {balance > 0 && (
            <button
              type="button"
              onClick={() => setSentTotal(null)}
              className={`${buttonClass} ${plainClass}`}
            >
              Give more
            </button>
          )}
        </div>
      ) : (
        <>
          <fieldset
            disabled={!canGive || pending}
            className="flex min-w-0 flex-col gap-2 disabled:opacity-60"
          >
            <legend className="sr-only">How many stamps to give</legend>
            <div className="grid grid-cols-4 gap-1.5">
              {quickPicks.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={!givingAll && typed === String(value)}
                  onClick={() => pick(String(value))}
                  className={`${buttonClass} ${!givingAll && typed === String(value) ? solidClass : plainClass}`}
                >
                  {value}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={givingAll}
                onClick={() => pick("", true)}
                className={`${buttonClass} ${givingAll ? solidClass : plainClass}`}
              >
                All
              </button>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <span className="shrink-0">Or type a number</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={givingAll ? String(balance) : typed}
                onChange={(event) => pick(event.target.value.replace(/\D/g, ""))}
                className={`min-h-11 w-full min-w-0 rounded-lg border border-black/15 bg-white px-3 tabular-nums dark:border-white/20 dark:bg-[#1c1c1f] ${slickFocusClass}`}
              />
            </label>
          </fieldset>

          {!termsAccepted ? (
            <p className="text-sm">Accept the shop terms first, then you can send a tip.</p>
          ) : balance <= 0 ? (
            <p className="text-sm">
              You have no stamps to give right now. Ship a project to earn some.
            </p>
          ) : (
            tooMany && (
              <p className="text-sm">
                You only have {balance} {stamps(balance)}.
              </p>
            )
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <span aria-hidden="true" className="flex-1" />

          {confirming ? (
            <div className="flex flex-col gap-2">
              <p role="status" className="text-sm font-medium">
                Give {amount} {stamps(amount)}? You can&apos;t take them back.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setConfirming(false)}
                  className={`${buttonClass} ${plainClass}`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={pending || !canGive || tooMany}
                  onClick={send}
                  className={`${buttonClass} ${solidClass}`}
                >
                  {pending ? "Giving..." : "Yes, give"}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={pending || !canGive || tooMany || amount < 1}
              onClick={() => (givingAll || amount > confirmAbove ? setConfirming(true) : send())}
              className={`${buttonClass} ${solidClass}`}
            >
              {pending
                ? "Giving..."
                : canGive && amount > 0
                  ? `Give ${amount} ${stamps(amount)}`
                  : "Give stamps"}
            </button>
          )}
        </>
      )}

      <p className="text-xs text-govuk-text-muted dark:text-white/65">
        Tips can&apos;t be taken back and don&apos;t change reviews.
        {sentTotal === null && given > 0 && ` You have given ${given} ${stamps(given)} so far.`}
      </p>
    </section>
  );
}
