# Embasst

## Slack outreach

Set `FEATURE_SLACK_OUTREACH=true` to enable the admin-driven consent DMs. The Slack
variables default to empty, which keeps the feature off:

- `SLACK_BOT_TOKEN` — bot token for the workspace app.
- `SLACK_SIGNING_SECRET` — from the app's Basic Information page.
- `SLACK_UPDATES_CHANNEL_ID` — channel people are invited to; blank hides the join button.
- `SLACK_OUTREACH_ALLOWED_SLACK_IDS` — comma-separated pilot allowlist; outside
  production an empty list sends nothing.

The bot needs the `chat:write`, `im:write`, `channels:manage`, `channels:read`,
and `emoji:read` scopes. Point the app's Interactivity request URL at
`/api/webhooks/slack/interactivity`.

## Admin MCP

Admins can connect an MCP client to `POST /api/mcp`. The endpoint is an OAuth
2.1 resource server with dynamic client registration, so clients that support
MCP OAuth only need the URL:

```sh
claude mcp add embassy --transport http http://localhost:3000/api/mcp
```

The client discovers the authorization server from
`/.well-known/oauth-protected-resource/api/mcp`, registers itself, opens
`/oauth/authorize` in a browser, and asks a signed-in admin to approve access.
Access tokens last one hour and come with a rotating refresh token. Every OAuth
grant includes `admin:read`; shop mutations require the `admin:write` scope.
The consent screen shows the client name, redirect URI, and requested scopes.

Discovery endpoints:

- `/.well-known/oauth-protected-resource`
- `/.well-known/oauth-protected-resource/api/mcp`
- `/.well-known/oauth-authorization-server`
- `/.well-known/openid-configuration`

Manual bearer tokens remain available as a fallback for clients that cannot do
OAuth. Mint and revoke them at `/admin/mcp`. They have an `admin:read` scope and
optionally `admin:write`, expire after 7–365 days, and are shown in full only
once.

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

Apply the `20261027130000_add_mcp_oauth` migration before deploying this
version.
