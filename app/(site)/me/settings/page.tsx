import { notFound } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import theme from "@/app/embassyTheme.module.css";
import MeNav from "../MeNav";
import AccountSummary from "./AccountSummary";
import CursorEffectSwitch from "./CursorEffectSwitch";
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
    },
  });
  if (!profile) notFound();

  return (
    <>
      <MeNav />
      <div
        className={`${theme.palette} ${theme.paper} relative mt-6 flex max-w-3xl flex-col gap-5 border-2 border-[var(--line)] p-3 shadow-[4px_4px_var(--offset)] sm:p-6`}
      >
        <header className="px-2 pt-2 pb-1">
          <p className="font-inconsolata text-xs font-semibold tracking-widest text-[var(--muted-ink)] uppercase">
            Hack Club Embassy
          </p>
          <h1 className={`${theme.heading} mt-2 text-4xl leading-[0.95] sm:text-5xl`}>
            Settings
          </h1>
        </header>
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
          <SettingRow
            title="Cursor effect"
            description="The pixel trail that follows your cursor."
          >
            <CursorEffectSwitch />
          </SettingRow>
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
            <SettingRow
              title="Slack update DMs"
              description="Project updates sent to you on Slack."
            >
              <SlackDmSwitch enabled={profile.slackDmConsent === "ALLOWED"} />
            </SettingRow>
          ) : null}
        </SettingsSection>
        <SettingsSection title="Sign out">
          <form method="post" action="/logout">
            <button
              type="submit"
              className="border border-[var(--line)] px-3 py-2 text-sm font-semibold text-[#a12622] hover:bg-[var(--lavender)] focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-red-400"
            >
              Sign out
            </button>
          </form>
        </SettingsSection>
      </div>
    </>
  );
}
