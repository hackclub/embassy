import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { setUpdateDmsAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function SlackUpdatesPage() {
  const current = await getCurrentUserWithRole();
  if (!current) redirect("/auth/signin?callbackUrl=%2Fslack%2Fupdates");

  const user = await prisma.user.findUnique({
    where: { id: current.id },
    select: { slackId: true, slackDmConsent: true },
  });

  const denied = user?.slackDmConsent === "DENIED";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-6 px-6 py-16">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Update DMs from Embassy</h1>
        <p className="text-muted-foreground text-sm">
          These are the occasional messages about deadlines, new features and things happening around
          Embassy. Project review results are separate and always arrive.
        </p>
      </div>

      {!user?.slackId ? (
        <p className="text-sm">Link your Slack account on your profile first, then come back here.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm">
            Status: <strong>{denied ? "turned off" : "turned on"}</strong>
          </p>
          <form action={setUpdateDmsAction}>
            <input type="hidden" name="action" value={denied ? "resume" : "stop"} />
            <button
              type="submit"
              className={
                denied
                  ? "bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium"
                  : "border-input rounded-md border px-4 py-2 text-sm font-medium"
              }
            >
              {denied ? "Turn update DMs back on" : "Stop update DMs"}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
