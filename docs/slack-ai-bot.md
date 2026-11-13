# Slack AI analyst

A workspace-wide Slack assistant. Everyone can chat with it; only Embassy
superadmins can use its tools to look up channels, people, message stats and
submission queues. It runs on the Hack Club AI chat completions API and reads
Slack through the bot token, so data answers come from real tool results.

## Configuration

Set these in the deployment environment:

| Variable                     | Purpose                                                               |
| ---------------------------- | --------------------------------------------------------------------- |
| `FEATURE_SLACK_AI`           | `true` turns the bot on.                                              |
| `HACKCLUB_AI_API_KEY`        | API key from <https://ai.hackclub.com/dashboard>.                     |
| `HACKCLUB_AI_MODEL`          | Model id, defaults to `z-ai/glm-4.7-flash`.                           |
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

Everyone can ask general questions. Superadmins can also look up:

- Which channels the bot can see and whether it is a member.
- Message count, active users and top posters for one channel over 1-30 days.
- Recent messages in a channel.
- Channel members and individual profiles.

Each question allows at most four tool calls. Stats are computed from up to 200
recent messages in the requested window, so very busy channels are approximate.

## Granting streak freezes

A superadmin can mention the bot with one person and ask for a freeze, for
example `@Diplomat give @alice streak freeze`. The bot answers this directly,
without the model, and grants a free freeze for the current UTC day to the
mentioned person's Embassy account (looked up by `User.slackId`). It refuses
when the sender is not a `SUPERADMIN`, when zero or several people are
mentioned, when the person has no Embassy account yet, or when they already
have a freeze for today.

## Access control

Chat has no Slack-ID allowlist. The old `SLACK_AI_ALLOWED_SLACK_IDS` variable is
ignored and can be removed from existing deployments.

Before every tool execution, the server looks up the signed Slack event's sender
by `User.slackId` and requires their current database role to be `SUPERADMIN`.
This check covers both Slack and Embassy tools, including injected tool runners.
Missing accounts, other roles (including `ADMIN`), and database lookup failures
cannot execute tools. Model instructions and tool arguments cannot grant access.
Superadmins must have their Slack account linked to their Embassy account.

The bot currently dispatches its tools directly, not through `/api/mcp`; this
gate is on that bot execution path. The separate token-authenticated admin MCP
API and its existing scopes are unchanged.

The bot ignores its own messages, edits and messages from other bots, and stores
only the Slack event id for de-duplication.
