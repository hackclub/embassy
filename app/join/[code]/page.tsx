import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { hashInviteCode } from "@/lib/invite-code";
import JoinPanel from "./JoinPanel";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Join a project",
  description: "Join a teammate's project on Hack Club Embassy.",
  robots: { index: false },
};

export default async function JoinProjectPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const user = await getCurrentUserWithRole();

  const project = await prisma.project.findUnique({
    where: { inviteCode: hashInviteCode(code), deletedAt: null },
    select: { title: true },
  });

  return (
    <div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-red">
        Join project
      </p>
      {!project ? (
        <>
          <p className="mt-4 text-sm text-govuk-black">
            This invite link isn&apos;t valid anymore. Ask the project owner for
            a fresh one.
          </p>
          <Link
            href="/me"
            className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-govuk-green px-5 text-sm font-bold text-govuk-white hover:bg-govuk-green-dark"
          >
            Go to your dashboard
          </Link>
        </>
      ) : (
        <>
          <h1 className="mt-2 font-pixel-hackers text-3xl text-govuk-black">
            {project.title}
          </h1>
          <p className="mt-3 text-sm text-govuk-black">
            {user
              ? "A teammate invited you to work on this project together."
              : "Sign in to accept the invite and work on this project together."}
          </p>
          {user ? (
            <JoinPanel title={project.title} code={code} />
          ) : (
            <Link
              href={`/api/auth/signin?callbackUrl=/join/${code}`}
              className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-govuk-green px-5 text-sm font-bold text-govuk-white hover:bg-govuk-green-dark"
            >
              Sign in to join
            </Link>
          )}
        </>
      )}
    </div>
  );
}
