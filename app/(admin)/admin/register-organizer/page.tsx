import { BuildingIcon, UsersIcon } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import MetricTile from "@/components/console/MetricTile";
import AddOrganizerForm from "../AddOrganizerForm";

const nextSteps = [
  "The person is promoted to organizer.",
  "Their YSWS org is registered under their account.",
  "They can order passports for their participants.",
];

export default async function AdminRegisterOrganizerPage() {
  await requireAdminPage();

  const [organizerCount, orgCount] = await Promise.all([
    prisma.user.count({ where: { role: "ORGANIZER" } }),
    prisma.org.count(),
  ]);

  return (
    <>
      <PageHeader
        title="Register an organizer"
        description="Promote someone to organizer and register their YSWS org so they can order passports. They must have signed in once."
        backHref="/admin"
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Section title="Organizer details">
          <AddOrganizerForm />
        </Section>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <MetricTile
              label="Organizers"
              value={organizerCount}
              icon={UsersIcon}
            />
            <MetricTile
              label="YSWS orgs"
              value={orgCount}
              icon={BuildingIcon}
            />
          </div>
          <Section title="What happens next">
            <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              {nextSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
