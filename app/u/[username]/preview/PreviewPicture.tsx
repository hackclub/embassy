import { avatar, previewSize, type nameLayout } from '@/lib/profile/preview/previewLayout';

export default function PreviewPicture({
	username,
	backdrop,
	showInitial,
	layout
}: {
	username: string;
	backdrop: string;
	showInitial: boolean;
	layout: ReturnType<typeof nameLayout>;
}) {
	return (
		<div style={{ display: 'flex', width: '100%', height: '100%', fontFamily: 'PolySans' }}>
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img src={backdrop} alt="" {...previewSize} style={{ position: 'absolute' }} />
			{showInitial ? (
				<div
					style={{
						display: 'flex',
						position: 'absolute',
						alignItems: 'center',
						justifyContent: 'center',
						left: avatar.left,
						top: avatar.top,
						width: avatar.size,
						height: avatar.size,
						fontSize: 120,
						lineHeight: 1,
						color: '#0b0c0c'
					}}
				>
					{username.charAt(0).toUpperCase()}
				</div>
			) : null}
			<div
				style={{
					display: 'flex',
					position: 'absolute',
					left: layout.left,
					top: layout.top,
					fontSize: layout.size,
					lineHeight: 1,
					whiteSpace: 'nowrap',
					color: '#ecebe8'
				}}
			>
				{username}
			</div>
		</div>
	);
}
