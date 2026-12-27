import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/org';
import { clientIpFrom } from '@/lib/client-ip';
import { getPublicProfile } from '@/lib/profile/publicProfile';
import { profileMetadata } from '@/lib/profile/preview/previewMetadata';
import { publicPageMetadata } from '@/lib/publicPageMetadata';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';
import JoinButton from './JoinButton';
import OwnerProfile from './editor/OwnerProfile';
import { loadOwner } from './loadOwner';
import ProfileShell from './ProfileShell';
import ProfileView from './ProfileView';
import { guestbookSection } from './guestbook/guestbookSection';
import { profileSocial } from './profileSocial';

type Props = {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ guestbook?: string | string[] }>;
};

// per request only, so metadata and page share one quota hit and one read
const load = cache(async (username: string) => {
  const ip = clientIpFrom((await headers()).get('x-forwarded-for'));
  const limit = await rateLimitIdentifier(`${ip}:ip`, RATE_LIMITS.publicPage);
  if (!limit.allowed) return 'limited' as const;
  return getPublicProfile(username);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const profile = await load((await params).username);
  if (!profile || profile === 'limited') {
    const title = profile ? 'Try again soon' : 'Page not found';
    return publicPageMetadata({ title, description: title });
  }
  return profileMetadata(profile);
}

export default async function ProfilePage({ params, searchParams }: Props) {
  const profile = await load((await params).username);
  if (!profile) notFound();
  const owner = profile === 'limited' ? null : await loadOwner(profile);
  const social = profile === 'limited' ? null : await profileSocial(profile.username);
  const guestbook =
    profile === 'limited'
      ? null
      : await guestbookSection(profile, (await searchParams).guestbook);
  if (owner && profile !== 'limited') {
    return <OwnerProfile profile={profile} owner={owner} social={social} guestbook={guestbook} />;
  }
  const canJoin = profile !== 'limited' && !profile.isPrivate && !(await getCurrentUser());
  return (
    <ProfileShell actions={canJoin ? <JoinButton username={profile.username} /> : undefined}>
      {profile === 'limited' ? (
        <p role="alert">Too many visits from your network. Try again in a minute.</p>
      ) : (
        <>
          <ProfileView profile={profile} social={social} />
          {guestbook}
        </>
      )}
    </ProfileShell>
  );
}
