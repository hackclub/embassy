import { getActiveUser } from '@/lib/active-user';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { guestbookOn, loadGuestbook } from '@/lib/profile/guestbook';
import { findVisibleMaker, type PublicProfile } from '@/lib/profile/publicProfile';
import { profileFontClasses, profileFontSizes } from '../fonts';
import Guestbook from './Guestbook';

export async function guestbookSection(
	{ username, font }: Pick<PublicProfile, 'username' | 'font'>,
	wantedPage: string | string[] | undefined
) {
	const maker = await findVisibleMaker(username);
	if (!maker || maker.isPrivate || !(await guestbookOn(maker.userId))) return null;
	const viewer = await getActiveUser();
	const actor = viewer ? await getCurrentUserWithRole() : null;
	const view = await loadGuestbook(
		maker.userId,
		viewer && { id: viewer.id, isAdmin: Boolean(actor && hasRole(actor.role, 'ADMIN')) },
		Number(wantedPage)
	);
	return (
		<Guestbook
			username={maker.username}
			view={view}
			headingClass={`${profileFontClasses[font]} ${profileFontSizes[font].heading}`}
		/>
	);
}
