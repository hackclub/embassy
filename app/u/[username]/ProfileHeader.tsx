import BannerCanvas from '@/app/components/pixel/BannerCanvas';
import type { MedalToGo } from '@/lib/profile/medalLines';
import type { PublicProfile } from '@/lib/profile/publicProfile';
import { accentRamps, accentSwatches } from './accentStyles';
import FitName from './FitName';
import MedalCase from './MedalCase';
import { profileFontClasses, profileFontSizes } from './fonts';
import ProfilePicture from './ProfilePicture';
import ProfileTags from './ProfileTags';
import { buttonClass, panelClass } from './surfaces';

export default function ProfileHeader({
  profile,
  onAddBio,
  social,
  medalsToGo
}: {
  profile: PublicProfile;
  social?: React.ReactNode;
  medalsToGo?: MedalToGo[];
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
          <ProfilePicture
            url={profile.avatarUrl}
            letter={profile.username.charAt(0).toUpperCase()}
            accentClass={accentSwatches[profile.accent]}
          />
          <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-1.5 sm:relative sm:pt-2 @min-[60rem]:grid-cols-[minmax(0,1fr)_auto] @min-[60rem]:gap-x-6">
            <div className="min-w-0 sm:pr-36 @min-[60rem]:col-span-2">
              <FitName
                name={profile.username}
                className={`${profileFontClasses[profile.font]} ${profileFontSizes[profile.font].name} pb-1 leading-none`}
              />
            </div>
            {profile.bio ? (
              <p className="max-w-2xl text-[0.95rem] break-words @min-[60rem]:col-start-1">
                {profile.bio}
              </p>
            ) : null}
            {social ? (
              <div className="flex max-sm:[&_a]:px-2.5 max-sm:[&_button]:px-2.5 sm:absolute sm:top-2 sm:right-0">
                {social}
              </div>
            ) : null}
            <MedalCase badges={profile.badges} medalsToGo={medalsToGo} />
            <ProfileTags tags={profile.tags} />
            {profile.links.length > 0 || (!profile.bio && onAddBio) ? (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm @min-[60rem]:col-start-1">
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
