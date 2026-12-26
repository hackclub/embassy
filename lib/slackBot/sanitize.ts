// everything the model writes is untrusted: it may repeat injected text
const tokenPattern = /(<[^<>\n]*>)/;
const trustedHost = /(^|\.)hackclub\.com$/i;
const domainLike = /[a-z0-9-]+\.[a-z]{2,}|:\/\//i;

// plain @channel does not notify today, but one parse flag would change that
export function defuseBroadcasts(text: string): string {
	return text
		.replace(/<!subteam\^[^>]*>/gi, 'a group')
		.replace(/<!(channel|here|everyone)(\|[^>]*)?>/gi, '$1')
		.replace(/@(?=(channel|here|everyone)\b)/gi, '');
}

function escapeText(text: string): string {
	return text
		.replace(/&(?!(amp|lt|gt);)/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;');
}

function hostOf(url: string): string | null {
	try {
		return new URL(url).hostname;
	} catch {
		return null;
	}
}

function safeToken(token: string, requesterId: string | undefined): string {
	const inner = token.slice(1, -1);

	if (inner.startsWith('@')) {
		const userId = inner.slice(1).split('|')[0];
		return userId && userId === requesterId ? `<@${userId}>` : 'someone';
	}
	if (inner.startsWith('!')) return escapeText(defuseBroadcasts(token).replace(/^<!.*>$/, ''));
	if (/^#[A-Z0-9]+(\|[^|]*)?$/.test(inner)) return token;

	const link = /^(https?:\/\/[^|\s]+|mailto:[^|\s]+)(?:\|(.*))?$/i.exec(inner);
	if (!link) return escapeText(token);
	const url = link[1]!;
	const label = link[2];
	if (label === undefined || label === url) return `<${url}>`;
	const host = hostOf(url);
	const safeLabel = defuseBroadcasts(label);
	if (host && trustedHost.test(host) && !domainLike.test(safeLabel)) return `<${url}|${safeLabel}>`;
	// show where an outside link really goes
	return `${escapeText(safeLabel)}: <${url}>`;
}

export function sanitizeModelReply(text: string, requesterId?: string): string {
	return text
		.split(tokenPattern)
		.map((part, index) =>
			index % 2 === 1 ? safeToken(part, requesterId) : escapeText(defuseBroadcasts(part))
		)
		.join('');
}
