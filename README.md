# Embasst

## Slack outreach

Set `FEATURE_SLACK_OUTREACH=true` to enable the admin-driven consent DMs. The Slack
variables default to empty, which keeps the feature off:

- `SLACK_BOT_TOKEN` — bot token for the workspace app.
- `SLACK_SIGNING_SECRET` — from the app's Basic Information page.
- `SLACK_UPDATES_CHANNEL_ID` — channel people are invited to; blank hides the join button.
- `SLACK_OUTREACH_ALLOWED_SLACK_IDS` — comma-separated pilot allowlist; outside
  production an empty list sends nothing.

The bot needs the `chat:write`, `im:write`, `channels:manage`, and `channels:read`
scopes. Point the app's Interactivity request URL at
`/api/webhooks/slack/interactivity`.
