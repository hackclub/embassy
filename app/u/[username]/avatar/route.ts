import { imageQuota, notFoundImage, proxyAvatar } from '@/lib/profile/image';
import { findVisibleMaker } from '@/lib/profile/publicProfile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const limited = await imageQuota(request);
  if (limited) return limited;
  const maker = await findVisibleMaker((await params).username);
  return maker?.avatarSource ? proxyAvatar(maker.avatarSource, maker.isPrivate) : notFoundImage();
}
