const CHANNEL = process.env.SLACK_HELLO_CHANNEL_ID?.trim();
const USER = process.env.SLACK_HELLO_USER_ID?.trim();
const TEXT = "mrrrp meow meow";

if (!CHANNEL || !USER) {
  console.error(
    "Set SLACK_HELLO_CHANNEL_ID and SLACK_HELLO_USER_ID before running the hello script.",
  );
  process.exit(1);
}

const token = process.env.SLACK_BOT_TOKEN?.trim();
if (!token) {
  console.error("SLACK_BOT_TOKEN is not set.");
  process.exit(1);
}

type SlackResponse = {
  ok?: boolean;
  error?: string;
  channel?: { id?: string };
};

async function api(
  method: string,
  body: Record<string, unknown>,
): Promise<SlackResponse> {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  const data = (await res.json()) as SlackResponse;
  if (!data.ok) {
    throw new Error(`${method} failed: ${data.error ?? `HTTP ${res.status}`}`);
  }
  return data;
}

async function main(): Promise<void> {
  await api("chat.postMessage", { channel: CHANNEL, text: TEXT });
  console.log(`Posted to channel ${CHANNEL}.`);

  const dm = await api("conversations.open", { users: USER });
  const channel = dm.channel?.id;
  if (!channel) throw new Error("conversations.open returned no channel id.");

  await api("chat.postMessage", { channel, text: TEXT });
  console.log(`Sent a DM to ${USER}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
