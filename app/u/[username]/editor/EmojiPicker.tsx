'use client';

import { useEffect, useState } from 'react';
import { searchEmojiAction } from '@/app/actions/profileEmojiSearch';
import { actionErrorMessage } from '@/lib/actionError';
import { emojiPrefix } from '@/lib/profile/stickers';
import StickerArt from '../StickerArt';
import { buttonClass } from './controls';

const debounceMs = 250;
const popularShown = 5;

export default function EmojiPicker({
  full,
  onPick
}: {
  full: boolean;
  onPick: (name: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{
    query: string;
    names: string[];
    error?: string;
  } | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = window.setTimeout(
      async () => {
        const next = await searchEmojiAction(query).then(
          (names) => ({ query, names }),
          (error) => ({ query, names: [], error: actionErrorMessage(error) })
        );
        if (!stale) setFound(next);
      },
      query ? debounceMs : 0
    );
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const names = found?.query ? found.names : (found?.names.slice(0, popularShown) ?? []);

  return (
    <div className="mt-3">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label="Search Slack emoji"
        placeholder="Search Slack emoji"
        maxLength={100}
        className="w-full rounded-md border border-current/20 bg-transparent px-2 py-1 text-sm"
      />
      <div className="mt-2 grid grid-cols-5 gap-2">
        {names.map((name) => (
          <button
            key={name}
            type="button"
            aria-label={`Add ${name}`}
            title={`:${name}:`}
            disabled={full}
            onClick={() => onPick(name)}
            className={`${buttonClass} aspect-square !px-1.5`}
          >
            <StickerArt id={`${emojiPrefix}${name}`} />
          </button>
        ))}
      </div>
      {query && found?.query === query && names.length === 0 ? (
        <p className="text-xs">{found.error ?? 'No emoji found.'}</p>
      ) : null}
    </div>
  );
}
