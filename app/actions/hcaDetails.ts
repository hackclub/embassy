"use server";

import { redirect } from "next/navigation";
import { auth, hcaExtendedScopes, signIn } from "@/auth";
import { markHcaFetched, safeRedirectPath } from "@/lib/hca-scopes";

export async function connectHcaDetails(formData: FormData): Promise<void> {
  const redirectTo = safeRedirectPath(formData.get("redirectTo"));
  const session = await auth();
  if (!session?.user) {
    redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent(redirectTo)}`);
  }
  // hca leaves out claims it has no value for, so the marker lets the page say nothing came back
  await signIn(
    "hackclub",
    { redirectTo: markHcaFetched(redirectTo) },
    { scope: hcaExtendedScopes() },
  );
}
