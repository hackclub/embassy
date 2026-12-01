"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { usePopupSignIn } from "./use-popup-sign-in";

export default function SignInButton({
  callbackUrl = "/me",
  className,
  children = "Sign in with Hack Club",
}: {
  callbackUrl?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const start = usePopupSignIn();
  const [pending, setPending] = useState(false);

  return (
    <Button
      disabled={pending}
      onClick={async () => {
        if (pending) return;
        setPending(true);
        try {
          await start(callbackUrl);
        } finally {
          setPending(false);
        }
      }}
      className={className}
    >
      {children}
    </Button>
  );
}
