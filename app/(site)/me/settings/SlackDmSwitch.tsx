import { setUpdateDmsAction } from "@/app/(site)/slack/updates/actions";
import SwitchControl from "./SwitchControl";

export default function SlackDmSwitch({ enabled }: { enabled: boolean }) {
  return (
    <form action={setUpdateDmsAction}>
      <input type="hidden" name="action" value={enabled ? "stop" : "resume"} />
      <SwitchControl type="submit" checked={enabled} label="Slack update DMs" />
    </form>
  );
}
