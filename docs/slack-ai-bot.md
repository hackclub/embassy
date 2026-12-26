# Embassy Diplomat Slack bot

A workspace-wide Slack assistant for Embassy. It answers questions about Embassy
from a reviewed facts file, shows makers their own account in a DM, and refuses
everything else. Superadmins also get tools for channels, people, message stats
and submission queues. It runs on the Hack Club AI chat completions API with
tool calling.

## Configuration

Set these in the deployment environment:

| Variable                     | Purpose                                                               |
| ---------------------------- | --------------------------------------------------------------------- |
| `FEATURE_SLACK_AI`           | `true` turns the bot on.                                              |
| `HACKCLUB_AI_API_KEY`        | API key from <https://ai.hackclub.com/dashboard>.                     |
| `HACKCLUB_AI_MODEL`          | Model id, defaults to `anthropic/claude-sonnet-5.6`. Needs tools.     |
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

- Embassy and basic Hack Club questions, from `lib/slackBot/knowledge.ts`. When a
  rule or number changes on the site, check that file.
- Off-topic requests get one short refusal. Unknown things are answered with
  "I don't know" and a pointer to a human.
- A message that sounds like danger or distress gets a fixed kind reply without
  calling the model (`lib/slackBot/safety.ts`).
- In a DM only: the sender's own stamps, streak, projects with review status and
  orders.

The scope and honesty rules are model instructions (`lib/slackBot/prompt.ts`), so
check them against a real model after changing the prompt or the model.

Superadmins can also look up:

- Which channels the bot can see and whether it is a member.
- Message count, active users and top posters for one channel over 1-30 days.
- Recent messages in a channel.
- Channel members and individual profiles.

Each question allows at most four tool calls. Messages keep their line breaks and
are cut at 12,000 characters; a threaded question carries the last 20 turns. Stats are computed from up to 200
recent messages in the requested window, so very busy channels are approximate.

## Own data

The person is the sender of the signed Slack event, matched on `User.slackId`.
The `my_*` tools take no arguments, and any the model sends are ignored. They are
offered only for a `message.im` event and check that again when run. In a channel
or thread the bot says it only shows this in DMs. They are read only and never
select names, emails or reviewer notes. A banned or unlinked account gets
nothing.

## Replies

Model text is sanitised before posting: broadcast and user group mentions are
removed, only the sender can be mentioned, and links outside `hackclub.com` are
shown with their real address.

## Access control

Chat has no Slack-ID allowlist. The old `SLACK_AI_ALLOWED_SLACK_IDS` variable is
ignored and can be removed from existing deployments.

Before every tool execution, the server looks up the signed Slack event's sender
by `User.slackId` and requires their current database role to be `SUPERADMIN`.
This check covers both Slack and Embassy tools, including injected tool runners.
The lookup tools are also only offered to superadmins.
Missing accounts, other roles (including `ADMIN`), and database lookup failures
cannot execute tools. Model instructions and tool arguments cannot grant access.
Superadmins must have their Slack account linked to their Embassy account.

The bot currently dispatches its tools directly, not through `/api/mcp`; this
gate is on that bot execution path. The separate token-authenticated admin MCP
API and its existing scopes are unchanged.

The bot ignores its own messages, edits and messages from other bots, and stores
only the Slack event id for de-duplication.
