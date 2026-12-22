export function plausibleScriptUrl(value = process.env.PLAUSIBLE_SCRIPT_URL): string | undefined {
	if (!value) return;
	try {
		const url = new URL(value);
		if (url.protocol !== 'https:' || url.username || url.password) return;
		return url.href;
	} catch {
		return;
	}
}

// also matches the encoded form inside a sign in callbackUrl
const giftPathPattern =
	/((?:\/|%(?:25)*2F)me(?:\/|%(?:25)*2F)gift(?:\/|%(?:25)*2F))[^?#&"]+/gi;

// runs in the browser before the tracker sends anything, so gift codes never leave
export const plausibleInit = `window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)},plausible.init=plausible.init||function(i){plausible.o=i||{}};plausible.init({transformRequest:function(payload){return JSON.parse(JSON.stringify(payload).replace(new RegExp(${JSON.stringify(giftPathPattern.source)},'${giftPathPattern.flags}'),'$1[REDACTED]'))}})`;
