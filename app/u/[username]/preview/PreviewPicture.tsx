import { frame, previewSize, shipLine, type nameLayout } from '@/lib/profile/preview/previewLayout';

const ink = '#0a0618';

// a hard outline and shadow, so white words stand out on the brightest banner
function PixelText({
	children,
	left,
	top,
	size,
	outline,
	shadow
}: {
	children: string;
	left: number;
	top: number;
	size: number;
	outline: number;
	shadow: number;
}) {
	const around = [-outline, 0, outline];
	const copies = [
		...around.flatMap((right) => around.map((down) => [right + shadow, down + shadow] as const)),
		...around.flatMap((right) => around.map((down) => [right, down] as const))
	];
	return (
		<div style={{ display: 'flex', position: 'absolute', left, top, fontSize: size, lineHeight: 1 }}>
			{[...copies.map((offset) => [...offset, ink] as const), [0, 0, '#ffffff'] as const].map(
				([right, down, color], index) => (
					<div
						key={index}
						style={{
							display: 'flex',
							position: 'absolute',
							left: right,
							top: down,
							color,
							whiteSpace: 'nowrap'
						}}
					>
						{children}
					</div>
				)
			)}
		</div>
	);
}

export default function PreviewPicture({
	username,
	ships,
	backdrop,
	showInitial,
	layout
}: {
	username: string;
	ships: number;
	backdrop: string;
	showInitial: boolean;
	layout: ReturnType<typeof nameLayout>;
}) {
	const line = shipLine(ships);
	return (
		<div style={{ display: 'flex', width: '100%', height: '100%', fontFamily: 'PixelHackers' }}>
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img src={backdrop} alt="" {...previewSize} style={{ position: 'absolute' }} />
			{showInitial ? (
				<div
					style={{
						display: 'flex',
						position: 'absolute',
						alignItems: 'center',
						justifyContent: 'center',
						left: frame.left + frame.border,
						top: frame.top + frame.border,
						width: frame.picture,
						height: frame.picture,
						fontSize: 120,
						lineHeight: 1,
						color: '#0b0c0c'
					}}
				>
					{username.charAt(0).toUpperCase()}
				</div>
			) : null}
			<PixelText {...layout}>{username}</PixelText>
			{line ? <PixelText {...layout.ships}>{line}</PixelText> : null}
		</div>
	);
}
