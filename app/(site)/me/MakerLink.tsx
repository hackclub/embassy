import Link from 'next/link';
import { slickFocusClass } from './cardFinish';

export default function MakerLink({
	handle,
	className = '',
	children,
	...rest
}: {
	handle: string | null | undefined;
	children: React.ReactNode;
} & Omit<React.ComponentProps<'a'>, 'href'>) {
	if (!handle) return <span className={className}>{children}</span>;
	return (
		<Link
			{...rest}
			href={`/u/${handle}`}
			prefetch={false}
			className={`hover:opacity-70 ${slickFocusClass} ${className}`}
		>
			{children}
		</Link>
	);
}
