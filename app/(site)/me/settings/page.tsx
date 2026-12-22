import { notFound } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import MeNav from "../MeNav";
import ProfileSettings from "../profile/ProfileSettings";
import AccountSummary from "./AccountSummary";
import CelebrationSwitch from "./CelebrationSwitch";
import GrantEmailForm from "./GrantEmailForm";
import SettingRow from "./SettingRow";
import SettingsSection from "./SettingsSection";
import SlackDmSwitch from "./SlackDmSwitch";
import StreakReminderSwitch from "./StreakReminderSwitch";
import ThemeSetting from "./ThemeSetting";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const profile = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      name: true,
      displayName: true,
      email: true,
      image: true,
      slackId: true,
      grantEmail: true,
      hackatimeUid: true,
      hackatimeLinkedAt: true,
      streakRemindersEnabled: true,
      slackDmConsent: true,
      celebrateInSlack: true,
    },
  });
  if (!profile) notFound();

  return (
    <>
      <MeNav />
      <header className="mt-6 mb-6">
        <h1 className="font-pixel-hackers text-4xl leading-[0.95] text-govuk-black sm:text-5xl">
          settings
        </h1>
      </header>
      <div className="flex max-w-2xl flex-col gap-4">
        <SettingsSection title="Account">
          <AccountSummary
            userId={user.id}
            name={profile.displayName ?? profile.name ?? ""}
            image={profile.image}
            slackId={profile.slackId}
            email={profile.email}
            hackatimeLinked={Boolean(
              profile.hackatimeUid ?? profile.hackatimeLinkedAt,
            )}
          />
        </SettingsSection>
        <ProfileSettings userId={user.id} />
        <SettingsSection
          title="HCB grant email"
          description="Card grants from the shop are sent to this address. Leave blank to use your login email."
        >
          <GrantEmailForm
            grantEmail={profile.grantEmail}
            loginEmail={profile.email}
          />
        </SettingsSection>
        <SettingsSection
          title="Appearance"
          description="Choose how Embassy looks on this device."
        >
          <ThemeSetting />
        </SettingsSection>
        <SettingsSection title="Notifications">
          <SettingRow
            title="Streak reminders"
            description="A nudge when your streak is about to lapse."
          >
            <StreakReminderSwitch
              initialEnabled={profile.streakRemindersEnabled}
            />
          </SettingRow>
          {profile.slackId ? (
            <>
              <SettingRow
                title="Slack update DMs"
                description="Project updates sent to you on Slack."
              >
                <SlackDmSwitch enabled={profile.slackDmConsent === "ALLOWED"} />
              </SettingRow>
              <SettingRow
                title="Celebrate my ships and streaks in Slack"
                description="Turn this off and the bot won't post about you or ping you."
              >
                <CelebrationSwitch initialEnabled={profile.celebrateInSlack} />
              </SettingRow>
            </>
          ) : null}
        </SettingsSection>
        <SettingsSection title="Sign out">
          <form method="post" action="/logout">
            <button
              type="submit"
              className="text-sm font-medium text-[#a12622] hover:underline dark:text-red-400"
            >
              Sign out
            </button>
          </form>
        </SettingsSection>
      </div>
    </>
  );
}
