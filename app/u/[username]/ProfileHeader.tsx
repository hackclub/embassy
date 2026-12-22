import BannerCanvas from '@/app/components/pixel/BannerCanvas';
import ShareButton from '@/app/components/publicPage/ShareButton';
import type { PublicProfile } from '@/lib/profile/publicProfile';
import { accentRamps, accentSwatches } from './accentStyles';
import FitName from './FitName';
import { profileFontClasses, profileFontSizes } from './fonts';
import ProfileTags from './ProfileTags';
import { buttonClass, panelClass } from './surfaces';

export default function ProfileHeader({
  profile,
  onAddBio,
  social
}: {
  profile: PublicProfile;
  social?: React.ReactNode;
  // only the maker gets one
  onAddBio?: () => void;
}) {
  return (
    <header className="relative">
      <div className={`${panelClass} overflow-hidden`}>
        <div className="h-28 sm:h-32">
          <BannerCanvas
            banner={profile.banner}
            ramp={accentRamps[profile.accent]}
            seedText={profile.username}
          />
        </div>
        <div className="flex flex-col gap-3 px-5 pb-4 sm:flex-row sm:gap-6 sm:px-6">
          <div
            className={`relative -mt-12 flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white text-4xl font-bold sm:-mt-14 sm:size-28 dark:border-[#1a1a1d] ${accentSwatches[profile.accent]}`}
          >
            <span aria-hidden="true">{profile.username.charAt(0).toUpperCase()}</span>
            {profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.avatarUrl} alt="" className="absolute inset-0 size-full object-cover" />
            ) : null}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:pt-2">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1 basis-60">
                <FitName
                  name={profile.username}
                  className={`${profileFontClasses[profile.font]} ${profileFontSizes[profile.font].name} pb-1 leading-none`}
                />
                {profile.bio ? (
                  <p className="mt-1 max-w-2xl text-[0.95rem] break-words">{profile.bio}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-start gap-2 min-[360px]:flex-nowrap max-sm:[&_a]:px-2.5 max-sm:[&_button]:px-2.5 [&>div]:items-end">
                {social}
                <ShareButton
                  url={`/u/${profile.username}`}
                  label="Share"
                  shareTitle={profile.username}
                  className={buttonClass}
                />
              </div>
            </div>
            <ProfileTags tags={profile.tags} badges={profile.badges} />
            {profile.links.length > 0 || (!profile.bio && onAddBio) ? (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                {!profile.bio && onAddBio ? (
                  <button type="button" onClick={onAddBio} className={buttonClass}>
                    Add a bio
                  </button>
                ) : null}
                {profile.links.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="min-h-6 font-medium break-all underline decoration-black/25 underline-offset-4 hover:decoration-current dark:decoration-white/30"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {profile.isPrivate ? (
        <p className="absolute top-3 left-3 z-20 rounded-lg bg-[#ffd257] px-3 py-1.5 text-xs font-bold text-[#0b0c0c]">
          Private: only you can see this
        </p>
      ) : null}
    </header>
  );
}
