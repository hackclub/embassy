# Slack AI analyst

A private Slack bot that answers questions about channels, people and message
stats. It runs on the Hack Club AI chat completions API and reads Slack through
the bot token, so answers come from real data instead of guesses.

## Configuration

Set these in the deployment environment:

| Variable                     | Purpose                                                               |
| ---------------------------- | --------------------------------------------------------------------- |
| `FEATURE_SLACK_AI`           | `true` turns the bot on.                                              |
| `HACKCLUB_AI_API_KEY`        | API key from <https://ai.hackclub.com/dashboard>.                     |
| `HACKCLUB_AI_MODEL`          | Model id, defaults to `z-ai/glm-4.7-flash`.                           |
| `SLACK_AI_ALLOWED_SLACK_IDS` | Comma-separated Slack user ids allowed to use it. Empty means nobody. |
| `SLACK_BOT_TOKEN`            | Bot token used for reads and replies.                                 |
| `SLACK_SIGNING_SECRET`       | Verifies incoming Slack events.                                       |

Run `prisma migrate deploy` for the `SlackAiEvent` table that de-duplicates
Slack retries.

## Slack app setup

1. Under **OAuth & Permissions**, add bot scopes: `app_mentions:read`,
   `im:history`, `channels:history`, `groups:history`, `channels:read`,
   `groups:read`, `users:read`, `chat:write`, `im:write`.
2. Under **Event Subscriptions**, enable events and set the request URL to
   `https://<your-host>/api/webhooks/slack/events`.
3. Subscribe to `message.im` and `app_mention`.
4. Reinstall the app so the scopes apply, then DM the bot.

The bot can only read channels it has been invited to. `conversations.history`
returns `not_in_channel` otherwise, which the assistant reports back.

## What it can answer

- Which channels the bot can see and whether it is a member.
- Message count, active users and top posters for one channel over 1-30 days.
- Recent messages in a channel.
- Channel members and individual profiles.

Each question allows at most four tool calls. Stats are computed from up to 200
recent messages in the requested window, so very busy channels are approximate.

## Privacy

Only the ids in `SLACK_AI_ALLOWED_SLACK_IDS` get answers. Anyone else receives
`This assistant is private.` The bot ignores its own messages, edits and
messages from other bots, and stores only the Slack event id for de-duplication.
