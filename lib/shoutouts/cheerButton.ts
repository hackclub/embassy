import type { SlackMessage } from '@/lib/slack';

export const cheerAction = 'shoutout_cheer';

export function withCheerButton(
	message: SlackMessage,
	shoutoutId: string,
	count: number
): SlackMessage {
	const label = count > 0 ? `Congratulate · ${count}` : 'Congratulate';
	return {
		text: message.text,
		blocks: [
			...message.blocks,
			{
				type: 'actions',
				elements: [
					{
						type: 'button',
						action_id: cheerAction,
						value: shoutoutId,
						text: { type: 'plain_text', text: label }
					}
				]
			}
		]
	};
}
