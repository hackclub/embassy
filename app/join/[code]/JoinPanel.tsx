"use client";

import { useEffect } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  joinProjectAction,
  type MemberActionResult,
} from "@/app/actions/project-members";

export default function JoinPanel({
  title,
  code,
}: {
  title: string;
  code: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<
    MemberActionResult | undefined,
    FormData
  >((_prev, formData) => joinProjectAction(formData), undefined);

  // land on the dashboard once the join goes through
  useEffect(() => {
    if (state?.ok) router.push("/me/projects");
  }, [state?.ok, router]);

  return (
    <>
      <form
        action={formAction}
        className="mt-6 flex flex-col items-center gap-3"
      >
        <input type="hidden" name="code" value={code} />
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-govuk-green px-5 text-sm font-bold text-govuk-white hover:bg-govuk-green-dark disabled:opacity-60"
        >
          {pending ? "Joining…" : "Join project"}
        </button>
      </form>
      {state?.error ? (
        <p role="alert" className="mt-3 text-sm font-bold text-govuk-red">
          {state.error}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-govuk-grey-4">
        Back to the project called “{title}” on your dashboard.
      </p>
    </>
  );
}
