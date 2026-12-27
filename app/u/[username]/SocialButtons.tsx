'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { setFollowAction } from '@/app/actions/profileSocial';
import { buttonClass } from './surfaces';

export default function SocialButtons({
  username,
  followers,
  viewer
}: {
  username: string;
  followers: number;
  viewer: 'own' | 'signedOut' | { followed: boolean };
}) {
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const followed = typeof viewer !== 'string' && viewer.followed;
  const count = <span className="text-govuk-text-muted">{followers}</span>;

  return (
    <div className="relative flex min-h-9 shrink-0 items-center">
      {viewer === 'own' ? (
        <span className="text-sm text-govuk-text-muted">
          {followers} {followers === 1 ? 'follower' : 'followers'}
        </span>
      ) : viewer === 'signedOut' ? (
        <Link
          href={`/auth/signin?callbackUrl=/u/${username}`}
          prefetch={false}
          rel="nofollow"
          className={`gap-1.5 ${buttonClass}`}
        >
          Follow {count}
        </Link>
      ) : (
        <button
          type="button"
          aria-pressed={followed}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError((await setFollowAction(username, !followed)).error ?? '');
            })
          }
          className={`gap-1.5 ${buttonClass} ${followed ? '!bg-black/10 dark:!bg-white/15' : ''}`}
        >
          {followed ? 'Following' : 'Follow'} {count}
        </button>
      )}
      <p
        role="alert"
        className="absolute top-full right-0 text-sm whitespace-nowrap text-[#a12622] empty:hidden dark:text-red-400"
      >
        {error}
      </p>
    </div>
  );
}
