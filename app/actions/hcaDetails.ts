"use server";

import { redirect } from "next/navigation";
import { auth, hcaExtendedScopes, signIn } from "@/auth";
import { safeRedirectPath } from "@/lib/hca-scopes";

export async function connectHcaDetails(formData: FormData): Promise<void> {
  const redirectTo = safeRedirectPath(formData.get("redirectTo"));
  const session = await auth();
  if (!session?.user) {
    redirect(`/api/auth/signin?callbackUrl=${encodeURIComponent(redirectTo)}`);
  }
  // signIn throws a redirect to Hack Club Auth, so let it propagate
  await signIn("hackclub", { redirectTo }, { scope: hcaExtendedScopes() });
}
