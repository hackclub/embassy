import type { PublicProfile } from '@/lib/profile/publicProfile';
import ProfileHeader from './ProfileHeader';
import { profileFontClasses, profileFontSizes } from './fonts';
import ProjectGrid from './ProjectGrid';
import StickerLayer from './StickerLayer';

export default function ProfileView({
  profile,
  stickerLayer,
  onAddBio,
  social
}: {
  profile: PublicProfile;
  stickerLayer?: React.ReactNode;
  onAddBio?: () => void;
  social?: React.ReactNode;
}) {
  return (
    <div className="relative flex flex-col gap-3">
      <ProfileHeader profile={profile} onAddBio={onAddBio} social={social} />
      <ProjectGrid
        projects={profile.projects}
        headingClass={`${profileFontClasses[profile.font]} ${profileFontSizes[profile.font].heading}`}
      />
      {stickerLayer ?? <StickerLayer stickers={profile.stickers} />}
    </div>
  );
}
