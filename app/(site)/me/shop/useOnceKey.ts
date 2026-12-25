import { useEffect, useRef, type FormEvent } from "react";

// outside the component: a timed out action lands in the error boundary, which remounts the form
const unanswered = new Map<string, string>();

// not the message or note: react empties those, and a retry must still match
const intentFields = ["itemId", "quantity", "region"];

export function onceKeyFor(form: FormData): { intent: string; key: string } {
  const intent = JSON.stringify(intentFields.map((name) => form.get(name)));
  const key = unanswered.get(intent) ?? crypto.randomUUID();
  unanswered.set(intent, key);
  return { intent, key };
}

export function forgetOnceKey(intent: string): void {
  unanswered.delete(intent);
}

export function useOnceKey(order: object | null, gift: object | null) {
  const sent = useRef<string | null>(null);

  // two effects, so an earlier success of one kind never clears the other's key
  useEffect(() => {
    if (order && sent.current) forgetOnceKey(sent.current);
  }, [order]);
  useEffect(() => {
    if (gift && sent.current) forgetOnceKey(sent.current);
  }, [gift]);

  // runs before react reads the form for the action
  return (event: FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const { intent, key } = onceKeyFor(new FormData(form));
    sent.current = intent;
    (form.elements.namedItem("onceKey") as HTMLInputElement).value = key;
  };
}
