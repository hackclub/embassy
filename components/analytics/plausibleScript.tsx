import { plausibleInit, plausibleScriptUrl } from '@/lib/plausible';

export default function PlausibleScript({ nonce }: { nonce?: string }) {
	const scriptUrl = plausibleScriptUrl();
	if (!scriptUrl) return null;
	return (
		<>
			<script async src={scriptUrl} nonce={nonce} />
			<script
				suppressHydrationWarning
				nonce={nonce}
				dangerouslySetInnerHTML={{ __html: plausibleInit }}
			/>
		</>
	);
}
