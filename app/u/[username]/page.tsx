import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { clientIpFrom } from '@/lib/client-ip';
import { getPublicProfile } from '@/lib/profile/publicProfile';
import { publicPageMetadata } from '@/lib/publicPageMetadata';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';
import { commentsButton } from './commentsButton';
import OwnerProfile from './editor/OwnerProfile';
import { loadOwner } from './loadOwner';
import ProfileShell from './ProfileShell';
import ProfileView from './ProfileView';
import { profileSocial } from './profileSocial';

type Props = { params: Promise<{ username: string }> };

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
  return publicPageMetadata({
    title: profile.username,
    description: `Projects shipped by ${profile.username} on Hack Club Embassy.`,
    imageUrl: profile.avatarUrl
  });
}

export default async function ProfilePage({ params }: Props) {
  const profile = await load((await params).username);
  if (!profile) notFound();
  const owner = profile === 'limited' ? null : await loadOwner(profile.username);
  const social =
    profile === 'limited' ? null : (
      <>
        {await profileSocial(profile.username)}
        {await commentsButton(profile.username)}
      </>
    );
  if (owner && profile !== 'limited') {
    return <OwnerProfile profile={profile} owner={owner} social={social} />;
  }
  return (
    <ProfileShell>
      {profile === 'limited' ? (
        <p role="alert">Too many visits from your network. Try again in a minute.</p>
      ) : (
        <ProfileView profile={profile} social={social} />
      )}
    </ProfileShell>
  );
}
