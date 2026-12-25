import { cache } from 'react';
import { prisma } from '../prisma';

// the nav and the username pop-up read the same person on every page
export const loadNavUser = cache((userId: string) =>
	prisma.user.findUnique({
		where: { id: userId },
		select: {
			image: true,
			slackId: true,
			bannedAt: true,
			makerProfile: { select: { userId: true, username: true } }
		}
	})
);
