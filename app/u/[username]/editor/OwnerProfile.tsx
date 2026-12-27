'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveProfileAction } from '@/app/actions/profileCustomise';
import { actionErrorMessage } from '@/lib/actionError';
import type { PublicProfile } from '@/lib/profile/publicProfile';
import ProfileShell from '../ProfileShell';
import ProfileView from '../ProfileView';
import AboutControls from './AboutControls';
import { buttonClass } from './controls';
import { draftFrom, inputFrom, previewOf, type Draft, type OwnerData } from './draft';
import EditableStickers from './EditableStickers';
import StickerControls from './StickerControls';
import ThemeControls from './ThemeControls';

export default function OwnerProfile({
  profile,
  owner,
  social,
  guestbook
}: {
  profile: PublicProfile;
  owner: OwnerData;
  social?: React.ReactNode;
  guestbook?: React.ReactNode;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, startSaving] = useTransition();
  const shown = draft ? previewOf(profile, draft) : profile;
  const change = (part: Partial<Draft>) => setDraft((old) => old && { ...old, ...part });

  const close = () => {
    setDraft(null);
    setSelected(null);
    setError('');
  };
  const save = () =>
    startSaving(async () => {
      const result = await saveProfileAction(inputFrom(draft!)).catch((failure) => ({
        error: actionErrorMessage(failure)
      }));
      if (result.error) return setError(result.error);
      router.refresh();
      close();
    });

  return (
    <div className={draft ? 'flex flex-1 flex-col lg:pr-80' : 'flex flex-1 flex-col'}>
      <ProfileShell
        actions={
          <nav aria-label="Your page" className="flex gap-2">
            <Link href="/me" prefetch={false} className={buttonClass}>
              Home
            </Link>
            {draft ? null : (
              <button
                type="button"
                onClick={() => setDraft(draftFrom(profile, owner))}
                className={buttonClass}
              >
                Edit
              </button>
            )}
          </nav>
        }
      >
        <ProfileView
          profile={shown}
          social={social}
          medalsToGo={owner.medalsToGo}
          stickerLayer={
            draft ? (
              <EditableStickers
                stickers={draft.stickers}
                selected={selected}
                onSelect={setSelected}
                onChange={(index, next) =>
                  change({
                    stickers: draft.stickers.map((old, at) => (at === index ? next : old))
                  })
                }
                onRemove={(index) => {
                  change({
                    stickers: draft.stickers.filter((_, at) => at !== index)
                  });
                  setSelected(null);
                }}
              />
            ) : undefined
          }
        />
        {guestbook}
      </ProfileShell>
      {draft ? (
        <aside
          aria-label="Edit your page"
          className="z-40 flex flex-col border-t border-black/10 bg-shell text-govuk-black lg:fixed lg:inset-y-0 lg:right-0 lg:w-80 lg:border-t-0 lg:border-l dark:border-white/10 dark:text-white"
        >
          <div className="flex flex-wrap items-center gap-2 p-3">
            <button type="button" onClick={save} disabled={saving} className={buttonClass}>
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button type="button" onClick={close} disabled={saving} className={buttonClass}>
              Cancel
            </button>
            <p
              role="alert"
              className="w-full text-sm text-[#a12622] empty:hidden dark:text-red-400"
            >
              {error}
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
            <StickerControls
              stickers={draft.stickers}
              shipped={profile.projects.length}
              emojiSearch={owner.emojiSearch}
              onChange={(stickers, next) => {
                change({ stickers });
                setSelected(next);
              }}
            />
            <ThemeControls
              theme={draft.theme}
              username={profile.username}
              onChange={(theme) => change({ theme })}
            />
            <AboutControls draft={draft} owner={owner} onChange={change} />
          </div>
        </aside>
      ) : null}
    </div>
  );
}
