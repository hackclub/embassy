import { imageQuota, notFoundImage, proxyStoredImage } from '@/lib/profile/image';
import {
  findVisibleMaker,
  listProfileProjects,
  ownImageKey,
  pictureToken
} from '@/lib/profile/publicProfile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ username: string; token: string }> }
) {
  const limited = await imageQuota(request);
  if (limited) return limited;
  const { username, token } = await params;
  const maker = await findVisibleMaker(username);
  if (!maker) return notFoundImage();
  const key = (await listProfileProjects(maker.userId))
    .map((project) => ownImageKey(project.thumbnailUrl))
    .find((candidate) => candidate !== null && pictureToken(candidate) === token);
  return key ? proxyStoredImage(key, maker.isPrivate) : notFoundImage();
}
