import Link from "next/link";
import { redirect } from "next/navigation";
import { signInPageUrl } from "@/lib/auth-url";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { validateAuthorizeParams } from "@/lib/mcp/oauth/requests";
import ConsentForm from "./ConsentForm";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Authorize MCP client",
  robots: { index: false, follow: false },
};

type AuthorizeSearchParams = Promise<
  Record<string, string | string[] | undefined>
>;

function authorizePath(
  params: Record<string, string | string[] | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) query.append(key, item);
    } else if (typeof value === "string") {
      query.set(key, value);
    }
  }
  return `/oauth/authorize?${query.toString()}`;
}

function ErrorCard({ title, message }: { title: string; message: string }) {
  return (
    <div className="grid min-h-svh place-items-center p-6">
      <div className="w-full max-w-lg rounded-xl bg-card p-6 text-sm ring-1 ring-foreground/10">
        <h1 className="font-heading text-lg font-medium">{title}</h1>
        <p className="mt-2 text-muted-foreground">{message}</p>
        <Link
          href="/me"
          className="mt-4 inline-block text-primary underline-offset-4 hover:underline"
        >
          Return to Embassy
        </Link>
      </div>
    </div>
  );
}

export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: AuthorizeSearchParams;
}) {
  const params = await searchParams;
  const validation = await validateAuthorizeParams(params);
  if (!validation.ok) {
    return (
      <ErrorCard
        title="Can't authorize this app"
        message={validation.description}
      />
    );
  }

  const user = await getCurrentUserWithRole();
  if (!user) {
    redirect(signInPageUrl(authorizePath(params)));
  }
  if (!hasRole(user.role, "ADMIN")) {
    return (
      <ErrorCard
        title="Admin access required"
        message="This MCP server is limited to Embassy admins. Sign in with an admin account to continue."
      />
    );
  }

  const request = validation.request;
  return (
    <div className="grid min-h-svh place-items-center p-6">
      <ConsentForm
        clientName={validation.client.name}
        redirectUri={request.redirectUri}
        scopes={request.scopes}
        responseType="code"
        clientId={request.clientId}
        codeChallenge={request.codeChallenge}
        codeChallengeMethod="S256"
        state={request.state}
        resource={request.resource}
        scope={request.scopes.join(" ")}
      />
    </div>
  );
}
