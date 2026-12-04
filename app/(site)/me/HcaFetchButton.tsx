"use client";

import { useFormStatus } from "react-dom";
import { connectHcaDetails } from "@/app/actions/hcaDetails";
import PendingLabel from "./PendingLabel";

export default function HcaFetchButton({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  const { pending, action } = useFormStatus();
  // inside the buy dialog the form is shared, so only react to our own action
  const opening = pending && action === connectHcaDetails;
  return (
    <button
      type="submit"
      formAction={connectHcaDetails}
      formNoValidate
      disabled={pending}
      aria-busy={opening}
      className={className}
    >
      <PendingLabel pending={opening} label="Opening Hack Club Auth…">
        {children}
      </PendingLabel>
    </button>
  );
}
