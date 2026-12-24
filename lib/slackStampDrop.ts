import type { SlackMessage } from '@/lib/slack';

export const stampDropClaimAction = 'stamp_drop_claim';

function stampsLabel(amount: number): string {
  return `${amount} stamp${amount === 1 ? '' : 's'}`;
}

export function buildStampDropMessage(drop: { id: string; amount: number }): SlackMessage {
  const stamps = stampsLabel(drop.amount);
  return {
    text: `Stamp drop! First to claim gets ${stamps}.`,
    blocks: [
      {
        type: 'section',
        text: { type: 'mrkdwn', text: `*Stamp drop!* First to claim gets *${stamps}*.` },
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            action_id: stampDropClaimAction,
            value: drop.id,
            style: 'primary',
            text: { type: 'plain_text', text: `Claim ${stamps}` },
          },
        ],
      },
    ],
  };
}

export function buildStampDropClaimedMessage(input: {
  amount: number;
  winnerSlackId: string;
}): SlackMessage {
  const stamps = stampsLabel(input.amount);
  return {
    text: `<@${input.winnerSlackId}> claimed ${stamps}.`,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Claimed!* <@${input.winnerSlackId}> got *${stamps}*.`,
        },
      },
    ],
  };
}
