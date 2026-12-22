'use server';

import { getActiveUser } from '@/lib/active-user';
import { searchEmoji } from '@/lib/profile/emoji';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';

export async function searchEmojiAction(query: string): Promise<string[]> {
  const user = await getActiveUser();
  if (!user || typeof query !== 'string') return [];
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileEmojiSearch);
  return quota.allowed ? searchEmoji(query) : [];
}
