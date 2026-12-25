import { palette } from './presentSprites';

export default function PixelSprite({
	rows,
	block = 4,
	className
}: {
	rows: string[];
	block?: number;
	className?: string;
}) {
	const width = rows[0]?.length ?? 0;
	return (
		<svg
			aria-hidden="true"
			viewBox={`0 0 ${width} ${rows.length}`}
			width={width * block}
			height={rows.length * block}
			shapeRendering="crispEdges"
			className={className}
		>
			{rows.flatMap((row, y) =>
				// one rect for each run of the same color
				[...row.matchAll(/([^.])\1*/g)].map(({ 0: run, index }) => (
					<rect
						key={`${index}-${y}`}
						x={index}
						y={y}
						width={run.length}
						height="1"
						fill={palette[run.charAt(0)]}
					/>
				))
			)}
		</svg>
	);
}
