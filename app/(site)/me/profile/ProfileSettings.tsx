import Link from 'next/link';
import ShareButton from '@/app/components/publicPage/ShareButton';
import { setGuestbookEnabledAction } from '@/app/actions/guestbook';
import { setProfilePublicAction } from '@/app/actions/profile';
import { loadProfileSettings } from '@/lib/profile/settings';
import { slickFocusClass, slickPillClass } from '../cardFinish';
import SettingRow from '../settings/SettingRow';
import SettingsSection from '../settings/SettingsSection';
import SwitchControl from '../settings/SwitchControl';
import ClaimForm from './ClaimForm';
import { publicFacts, slackNameFact } from './publicFacts';

const actionClass = `${slickPillClass} inline-flex min-h-11 items-center ${slickFocusClass}`;

export default async function ProfileSettings({ userId }: { userId: string }) {
  const { profile } = await loadProfileSettings(userId);
  return (
    <SettingsSection title="Public profile" description={publicFacts}>
      <ClaimForm currentUsername={profile?.username ?? null} />
      {profile ? (
        <>
          <SettingRow
            title="Profile page"
            description={
              profile.hiddenByStaff
                ? 'An admin turned this off. Ask in #embassy if you think that is a mistake.'
                : `${profile.isPublic ? 'On: anyone with the link can see it.' : 'Off.'} ${slackNameFact}`
            }
          >
            <form action={setProfilePublicAction}>
              <input type="hidden" name="isPublic" value={String(!profile.isPublic)} />
              <SwitchControl type="submit" checked={profile.isPublic} label="Profile page" />
            </form>
          </SettingRow>
          <SettingRow title="Guestbook" description="Makers can leave one sticker on your page">
            <form action={setGuestbookEnabledAction}>
              <input type="hidden" name="guestbookEnabled" value={String(!profile.guestbookEnabled)} />
              <SwitchControl type="submit" checked={profile.guestbookEnabled} label="Guestbook" />
            </form>
          </SettingRow>
            <div className="flex flex-wrap items-start gap-2 py-2">
              <Link href={`/u/${profile.username}`} prefetch={false} className={actionClass}>
              View and edit /u/{profile.username}
              </Link>
            {profile.isPublic ? (
              <div className="min-w-0 flex-1">
                <ShareButton
                  url={`/u/${profile.username}`}
                  label="Share link"
                  shareTitle={profile.username}
                  className={actionClass}
                />
              </div>
          ) : null}
          </div>
        </>
      ) : null}
    </SettingsSection>
  );
}
