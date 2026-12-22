'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { setFollowAction, setLikeAction, type SocialState } from '@/app/actions/profileSocial';
import { buttonClass } from './surfaces';

export default function SocialButtons({
  username,
  likes,
  followers,
  viewer
}: {
  username: string;
  likes: number;
  followers: number;
  viewer: 'own' | 'signedOut' | { liked: boolean; followed: boolean };
}) {
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const state = typeof viewer === 'string' ? null : viewer;
  const buttons = [
    {
      label: state?.liked ? 'Liked' : 'Like',
      own: likes === 1 ? 'like' : 'likes',
      count: likes,
      pressed: Boolean(state?.liked),
      toggle: () => setLikeAction(username, !state?.liked)
    },
    {
      label: state?.followed ? 'Following' : 'Follow',
      own: followers === 1 ? 'follower' : 'followers',
      count: followers,
      pressed: Boolean(state?.followed),
      toggle: () => setFollowAction(username, !state?.followed)
    }
  ];
  const run = (toggle: () => Promise<SocialState>) =>
    startTransition(async () => {
      setError((await toggle()).error ?? '');
    });

  return (
    <ul className="relative flex min-h-9 shrink-0 items-center gap-2">
      {buttons.map((button) => (
        <li key={button.own}>
          {viewer === 'own' ? (
            <span className="text-sm text-govuk-text-muted">
              {button.count} {button.own}
            </span>
          ) : viewer === 'signedOut' ? (
            <Link
              href={`/auth/signin?callbackUrl=/u/${username}`}
              prefetch={false}
              rel="nofollow"
              className={`gap-1.5 ${buttonClass}`}
            >
              {button.label} <span className="text-govuk-text-muted">{button.count}</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-pressed={button.pressed}
              disabled={pending}
              onClick={() => run(button.toggle)}
              className={`gap-1.5 ${buttonClass} ${button.pressed ? '!bg-black/10 dark:!bg-white/15' : ''}`}
            >
              {button.label} <span className="text-govuk-text-muted">{button.count}</span>
            </button>
          )}
        </li>
      ))}
      <li
        role="alert"
        className="absolute top-full right-0 text-sm whitespace-nowrap text-[#a12622] empty:hidden dark:text-red-400"
      >
        {error}
      </li>
    </ul>
  );
}
