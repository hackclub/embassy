import { prisma } from '../prisma';
import { shippedStatuses } from './shipped';

const followedEnough = 3;
const suggestionLimit = 6;
// far enough back to find six different makers
const shipScanLimit = 200;

// usernames only, so no user id can reach the browser
export async function suggestedMakers(viewerId: string): Promise<string[]> {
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
					userId: true,
					profileHiddenBy: { select: { userId: true } },
					user: { select: { makerProfile: { select: { username: true } } } }
				}
			}
		}
	});
	const found = new Set<string>();
	for (const { project } of ships) {
		if (!project || project.profileHiddenBy.some((hidden) => hidden.userId === project.userId)) {
			continue;
		}
		const username = project.user.makerProfile?.username;
		if (username) found.add(username);
		if (found.size === suggestionLimit) break;
	}
	return [...found];
}
