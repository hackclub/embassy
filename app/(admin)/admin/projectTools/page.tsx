import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DoubleDipForm,
  RosterForms,
  SendAsTeamForm,
  type RosterMember,
} from "./ProjectActions";
import { loadHeldShips } from "@/lib/heldShips";
import { reservedNamesOf } from "@/lib/reservedNames";
import HeldShips from "./HeldShips";
import { loadUnclearJournals } from "@/lib/unclearJournals";
import UnclearJournals from "./UnclearJournals";
import { ReleaseNameForm } from "./ReleaseNameForm";
import { userLookupWhere } from "./userLookup";

type SearchParams = Promise<{
  projectQuery?: string;
  projectId?: string;
  userQuery?: string;
}>;

const resultLimit = 10;

function formatDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export default async function ProjectToolsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const actor = await requireAdminPage();
  const canViewNames = hasPIIAccess(actor.role);
  const { projectQuery, projectId, userQuery } = await searchParams;
  const userSearchLabel = canViewNames
    ? "User id, email or Slack id"
    : "User id or Slack id";
  const projectTerm = projectQuery?.trim() ?? "";
  const userTerm = userQuery?.trim() ?? "";

  const projectMatches = projectTerm
    ? await prisma.project.findMany({
        where: {
          OR: [
            { id: projectTerm },
            { title: { contains: projectTerm, mode: "insensitive" } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: resultLimit,
        select: { id: true, title: true },
      })
    : [];

  const selectedProject = projectId
    ? await prisma.project.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          title: true,
          doubleDipYsws: true,
          doubleDipMatchedOn: true,
          doubleDipCheckedAt: true,
          members: {
            orderBy: { joinedAt: "asc" },
            select: {
              userId: true,
              role: true,
              user: { select: nameSelectFor(canViewNames) },
            },
          },
        },
      })
    : null;

  const userMatches = userTerm
    ? await prisma.user.findMany({
        where: userLookupWhere(userTerm, canViewNames),
        take: resultLimit,
        select: { id: true, ...nameSelectFor(canViewNames) },
      })
    : [];

  const reservedNames = selectedProject
    ? await reservedNamesOf(prisma, selectedProject.id)
    : [];

  const [heldShips, unclearJournals] = await Promise.all([
    loadHeldShips(actor),
    loadUnclearJournals(actor),
  ]);

  const slackNames = await slackNamesFor([
    ...heldShips.flatMap((ship) => [
      ship.makerSlackId,
      ...ship.others.map((other) => other.makerSlackId),
    ]),
    ...(selectedProject?.members.map((member) => member.user.slackId) ?? []),
    ...userMatches.map((user) => user.slackId),
    ...unclearJournals.map((journal) => journal.makerSlackId),
  ]);

  const roster: RosterMember[] =
    selectedProject?.members.map((member) => ({
      userId: member.userId,
      role: member.role,
      label: viewerName(
        member.user,
        slackNames,
        canViewNames,
        "unnamed member",
      ),
    })) ?? [];

  return (
    <>
      <PageHeader
        title="Project tools"
        description="Pay held ships, fix up a project's team and double-dip check, or export a user's stamp ledger."
        backHref="/admin"
      />

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <HeldShips ships={heldShips} slackNames={slackNames} />
          <UnclearJournals journals={unclearJournals} slackNames={slackNames} />
          <Section
            title="Find a project"
            description="Search by project id or title."
          >
            <form className="flex gap-2" method="get">
              <Input
                name="projectQuery"
                defaultValue={projectTerm}
                aria-label="Project id or title"
                placeholder="Project id or title"
              />
              <Button type="submit">Search</Button>
            </form>
            {projectMatches.length > 0 && (
              <ul className="mt-4 divide-y text-sm" role="list">
                {projectMatches.map((project) => (
                  <li
                    key={project.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="truncate font-medium">
                      {project.title}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      render={
                        <a
                          href={`?projectQuery=${encodeURIComponent(projectTerm)}&projectId=${project.id}`}
                        />
                      }
                    >
                      Open
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {projectTerm && projectMatches.length === 0 && (
              <p className="mt-4 text-sm text-muted-foreground">
                No projects match.
              </p>
            )}
          </Section>

          {selectedProject && (
            <Section title={selectedProject.title}>
              <div className="space-y-6">
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    {selectedProject.doubleDipCheckedAt
                      ? `Last checked ${formatDate(selectedProject.doubleDipCheckedAt)}: ${
                          selectedProject.doubleDipYsws
                            ? `matches ${selectedProject.doubleDipYsws} (${selectedProject.doubleDipMatchedOn})`
                            : "no match"
                        }.`
                      : "Never checked for double dip."}
                  </p>
                  <DoubleDipForm projectId={selectedProject.id} />
                </div>
                <ReleaseNameForm
                  projectId={selectedProject.id}
                  names={reservedNames}
                />
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Joins every member&apos;s pending submission into one team
                    ship and sends it for review once.
                  </p>
                  <SendAsTeamForm projectId={selectedProject.id} />
                </div>
                <RosterForms projectId={selectedProject.id} members={roster} />
              </div>
            </Section>
          )}
        </div>

        <Section
          title="Find a user"
          description={`Search by ${canViewNames ? "user id, email or Slack id" : "user id or Slack id"}.`}
        >
          <form className="flex gap-2" method="get">
            <Input
              name="userQuery"
              defaultValue={userTerm}
              aria-label={userSearchLabel}
              placeholder={userSearchLabel}
            />
            <Button type="submit">Search</Button>
          </form>
          {userMatches.length > 0 && (
            <ul className="mt-4 divide-y text-sm" role="list">
              {userMatches.map((user) => (
                <li
                  key={user.id}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {viewerName(
                        user,
                        slackNames,
                        canViewNames,
                        "unnamed user",
                      )}
                    </p>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {user.id}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    render={<a href={`/admin/users/${user.id}/ledger`} />}
                  >
                    Export ledger CSV
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {userTerm && userMatches.length === 0 && (
            <p className="mt-4 text-sm text-muted-foreground">
              No users match.
            </p>
          )}
        </Section>
      </div>
    </>
  );
}
