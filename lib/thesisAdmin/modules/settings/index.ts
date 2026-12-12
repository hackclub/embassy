import { getZineBonusEnabled } from "@/lib/appSettings";
import { changeZineBonusEnabled } from "@/lib/services/zineBonusSetting.service";
import { invalid } from "../../errors";
import { defineModule, defineRoute } from "../../module";
import { apiServiceActor } from "../../serviceActor";
import { ok } from "../../types";
import { fields, optional } from "../../validation";

async function listSettings() {
  return {
    settings: [
      {
        key: "zine_bonus_enabled",
        label: "Zine bonus payouts",
        type: "boolean",
        value: await getZineBonusEnabled(),
        superadmin: false,
      },
    ],
  };
}

export const settingsModule = defineModule({
  key: "settings",
  actions: ["get", "update"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/settings",
      action: "get",
      handler: async () => ok(await listSettings()),
    }),
    defineRoute({
      method: "PATCH",
      pattern: "/settings",
      action: "update",
      body: { zineBonusEnabled: optional(fields.boolean()) },
      handler: async (context) => {
        const { zineBonusEnabled } = context.body;
        if (zineBonusEnabled === undefined) {
          throw invalid("Send at least one setting to change.");
        }
        const current = await getZineBonusEnabled();
        if (current !== zineBonusEnabled) {
          await changeZineBonusEnabled({
            actor: await apiServiceActor(context),
            enabled: zineBonusEnabled,
          });
        }
        return ok(await listSettings());
      },
    }),
  ],
});
