import Link from 'next/link';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';

export default function JoinButton({ username }: { username: string }) {
	return (
		<Link
			href={`/u/${username}/join`}
			prefetch={false}
			rel="nofollow"
			className={`inline-flex min-h-9 items-center justify-center rounded-lg bg-black px-3.5 text-sm font-medium text-white hover:opacity-80 dark:bg-white dark:text-black ${slickFocusClass}`}
		>
			Make yours
		</Link>
	);
}
