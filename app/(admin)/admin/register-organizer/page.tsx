import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";
import PageHeader from "@/components/console/page-header";
import Section from "@/components/console/section";
import AddOrganizerForm from "../AddOrganizerForm";

export default async function AdminRegisterOrganizerPage() {
  const user = await getCurrentUserWithRole();

  if (!user || !hasRole(user.role, "ADMIN")) {
    redirect("/admin");
  }

  return (
    <>
      <PageHeader
        title="Register an organizer"
        description="Promote someone to organizer and register their YSWS org so they can order passports. They must have signed in once."
        backHref="/admin"
      />

      <Section title="Organizer details">
        <AddOrganizerForm />
      </Section>
    </>
  );
}
