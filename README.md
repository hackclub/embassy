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

## Admin MCP

Admins can connect an MCP client to `POST /api/mcp` with a personal access
token. Mint and revoke tokens at `/admin/mcp`. Tokens have an `admin:read`
scope and optionally `admin:write`, expire after 7–365 days, and are shown in
full only once.

```sh
curl -X POST http://localhost:3000/api/mcp \
  -H "Authorization: Bearer mcp_..." \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'
```

Read tools cover users, projects, journals, submissions, credits, passport
orders, shop items, and shop orders. Write tools only manage shop items. The
MCP is admin-only; it never returns addresses, birthdates, phone numbers,
recipient names or emails, encrypted tokens, or maker order notes.
