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
