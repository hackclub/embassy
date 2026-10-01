import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/org";

export const metadata: Metadata = {
  title: "Log out",
  description: "Log out of your Hack Club Embassy account.",
  robots: { index: false },
};

/**
 * The linkable logout destination.
 *
 * This is a page, not a handler, precisely so that GET does not clear the
 * session: an <img src="/logout"> on another site would otherwise sign anyone
 * out. The confirm button is a real form POST to /api/logout, which is where
 * the same-origin check and the actual signOut live.
 */
export default async function LogoutPage() {
  const user = await getCurrentUser();

  return (
    <div className="max-w-2xl mx-auto px-6 py-12">
      <div className="govuk-panel">
        <h1 className="mb-3 text-2xl font-bold sm:text-3xl">
          {user ? "Log out?" : "You're already logged out"}
        </h1>
        <p className="mx-auto mb-6 max-w-md text-sm text-govuk-grey-2">
          {user ? (
            <>
              You&apos;re signed in{user.name ? <> as <strong>{user.name}</strong></> : null}.
              Logging out ends this session on this device.
            </>
          ) : (
            "There's no active session on this device."
          )}
        </p>

        {user ? (
          // method/action, not a JS onClick: this has to work before hydration.
          <form method="POST" action="/api/logout">
            <button type="submit" className="govuk-button">
              Log out
            </button>
          </form>
        ) : (
          <Link href="/" className="govuk-button govuk-button--secondary">
            Back to the site
          </Link>
        )}
      </div>
    </div>
  );
}
