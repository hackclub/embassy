import { plausibleScriptUrl } from '@/lib/plausible';

const plausibleInit =
	'window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init()';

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
