'use client';

import { useState } from 'react';
import FreezeIcon from '@/app/components/badges/FreezeIcon';
import { embassyEndText } from '@/lib/embassyEnd';
import PixelSprite from './PixelSprite';
import styles from './holidayPresent.module.css';
import { bodySprite, bodyTop, daySprite, lidSprite } from './presentSprites';

// where each scrap ends up sideways, how high it gets and where it falls to
const confetti = [
	[-88, 62, 26],
	[-70, 98, 4],
	[-56, 40, 40],
	[-42, 118, -20],
	[-28, 72, 34],
	[-14, 104, -6],
	[-6, 50, 44],
	[8, 122, -28],
	[20, 76, 30],
	[32, 108, -2],
	[46, 44, 42],
	[58, 92, 10],
	[74, 60, 30],
	[86, 84, 16]
] as const;

const flakes = ['middle', 'left', 'right'] as const;

type Props = { freezes: number; cookie: string; children: React.ReactNode };

export default function HolidayPresent({ freezes, cookie, children }: Props) {
	const [open, setOpen] = useState(false);

	function openPresent() {
		if (open) return;
		setOpen(true);
		document.cookie = `${cookie}=opened; path=/; max-age=2592000; samesite=lax`;
	}

	return (
		<div className={styles.row}>
			{children}
			<div className={styles.present} data-open={open ? '' : undefined}>
				<div className={styles.stage}>
					<button
						type="button"
						aria-label="Open your present"
						aria-disabled={open}
						onClick={openPresent}
						className={`${styles.box} focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue`}
					>
						<span className={styles.hop}>
							<PixelSprite rows={bodySprite} className={styles.body} />
							<PixelSprite rows={lidSprite} className={styles.lid} />
						</span>
					</button>
					{open && (
						<div aria-hidden="true" className={styles.burst} style={{ top: bodyTop * 4 }}>
							{confetti.map(([x, up, fall], index) => (
								<span
									key={x}
									className={styles.scrap}
									style={
										{
											'--x': `${x}px`,
											'--up': `${-up}px`,
											'--fall': `${fall}px`,
											'--index': index % 4
										} as React.CSSProperties
									}
								/>
							))}
							{freezes > 0 ? (
								flakes.slice(0, freezes).map((place) => (
									<span key={place} className={`${styles.gift} ${styles[place]}`}>
										<FreezeIcon className={styles.float} />
									</span>
								))
							) : (
								<span className={`${styles.gift} ${styles.middle}`}>
									<PixelSprite rows={daySprite} className={styles.float} />
								</span>
							)}
						</div>
					)}
				</div>
				<p aria-live="polite" className={`${styles.words} font-polysans`}>
					{open && (
						<span className={styles.pop}>
							<span className="font-pixel-hackers block text-2xl leading-none text-govuk-black">
								{freezes > 0 ? `${freezes} free ${freezes === 1 ? 'freeze' : 'freezes'}` : '1 more month'}
							</span>
							{freezes > 0 && (
								<span className="mt-1 block text-sm leading-tight text-govuk-text-muted">
									for the holidays
								</span>
							)}
							<span className="mt-1 block text-sm leading-tight text-govuk-black">
								Embassy extended to {embassyEndText()}
							</span>
						</span>
					)}
				</p>
			</div>
		</div>
	);
}
