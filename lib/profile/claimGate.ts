import { loadNavUser } from './navUser';

// any failure means no pop-up: a broken lookup must never lock someone out of their pages
export async function shouldAskForUsername(userId: string): Promise<boolean> {
  try {
    const user = await loadNavUser(userId);
    return Boolean(user && !user.bannedAt && !user.makerProfile);
  } catch {
    return false;
  }
}
