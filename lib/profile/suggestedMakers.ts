import { prisma } from '../prisma';
import { bannerFrom, type Banner } from './banners';
import { accentFrom, type Accent } from './customise';
import { shippedStatuses } from './shipped';

const followedEnough = 3;
const suggestionLimit = 6;
// far enough back to find six different makers
const shipScanLimit = 200;

// goes to the browser, so never a user id
export type SuggestedMaker = { username: string; accent: Accent; banner: Banner; ship: string };

export async function suggestedMakers(viewerId: string): Promise<SuggestedMaker[]> {
	const following = await prisma.makerFollow.count({ where: { followerId: viewerId } });
	if (following >= followedEnough) return [];
	const ships = await prisma.submission.findMany({
		where: {
			status: { in: [...shippedStatuses] },
			project: {
				is: {
					deletedAt: null,
					permanentlyRejectedAt: null,
					user: {
						id: { not: viewerId },
						bannedAt: null,
						makerProfile: { is: { isPublic: true, hiddenByStaffAt: null } },
						followers: { none: { followerId: viewerId } }
					}
				}
			}
		},
		orderBy: { createdAt: 'desc' },
		take: shipScanLimit,
		select: {
			project: {
				select: {
					title: true,
					userId: true,
					profileHiddenBy: { select: { userId: true } },
					user: { select: { makerProfile: { select: { username: true, accent: true, banner: true } } } }
				}
			}
		}
	});
	const found = new Map<string, SuggestedMaker>();
	for (const { project } of ships) {
		const maker = project?.user.makerProfile;
		if (!maker || found.has(maker.username)) continue;
		if (project.profileHiddenBy.some((hidden) => hidden.userId === project.userId)) continue;
		found.set(maker.username, {
			username: maker.username,
			accent: accentFrom(maker.accent),
			banner: bannerFrom(maker.banner),
			ship: project.title
		});
		if (found.size === suggestionLimit) break;
	}
	return [...found.values()];
}
