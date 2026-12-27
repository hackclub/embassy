import Link from 'next/link';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';
import type { FontId } from '@/lib/profile/fonts';
import type { PublicProjectPage } from '@/lib/profile/publicProject';
import { profileFontClasses } from '../fonts';
import ProjectPicture from '../ProjectPicture';
import { buttonClass, panelClass } from '../surfaces';

function StandoutMark() {
	return (
		<p className="flex items-center gap-2 font-pixel-hackers text-lg leading-none">
			<svg
				aria-hidden="true"
				viewBox="0 0 9 9"
				shapeRendering="crispEdges"
				className="size-4.5 text-[#c98a12] dark:text-[#ffc95c]"
			>
				<path
					fill="currentColor"
					d="M4 0h1v2H4zM3 2h3v1H3zM0 3h9v1H0zM1 4h7v1H1zM2 5h5v1H2zM2 6h5v1H2zM1 7h3v1H1zM5 7h3v1H5zM1 8h1v1H1zM7 8h1v1H7z"
				/>
			</svg>
			Standout
		</p>
	);
}

export default function ProjectView({
	project,
	font
}: {
	project: PublicProjectPage;
	font: FontId;
}) {
	const { username, name, description, pictureUrl, codeUrl, demoUrl, ships, shippedOn } = project;
	const links = [
		{ label: 'Demo', url: demoUrl },
		{ label: 'Code', url: codeUrl }
	];
	return (
		<article className="flex flex-col gap-4">
			<Link
				href={`/u/${username}`}
				prefetch={false}
				className={`self-start text-sm font-medium hover:opacity-70 ${slickFocusClass}`}
			>
				<span aria-hidden="true">&#8592; </span>
				{username}
			</Link>
			<div
				className={`grid items-start gap-5 lg:gap-8 ${pictureUrl ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : ''}`}
			>
				{pictureUrl ? (
					<div className={`${panelClass} overflow-hidden`}>
						<ProjectPicture url={pictureUrl} name={name} whole />
					</div>
				) : null}
				<div className="flex min-w-0 flex-col items-start gap-4">
					<h1
						className={`${profileFontClasses[font]} text-4xl leading-none break-words lg:text-5xl`}
					>
						{name}
					</h1>
					{project.standout ? <StandoutMark /> : null}
					{description ? (
						<p className="max-w-2xl text-[0.95rem] break-words whitespace-pre-line">
							{description}
						</p>
					) : null}
					{shippedOn ? (
						<p className="text-sm text-govuk-text-muted">
							{ships > 1 ? `Shipped ${ships} times, last on ${shippedOn}` : `Shipped ${shippedOn}`}
						</p>
					) : null}
					<div className="flex flex-wrap gap-2">
						{links.map(({ label, url }) =>
							url ? (
								<a
									key={label}
									href={url}
									target="_blank"
									rel="noopener noreferrer nofollow"
									className={buttonClass}
								>
									{label}
									<span className="sr-only"> of {name}</span>
								</a>
							) : null
						)}
					</div>
					{project.isPrivate ? (
						<p className="text-sm">Private: only you can see this</p>
					) : null}
				</div>
			</div>
		</article>
	);
}
