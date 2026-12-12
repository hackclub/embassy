import { loadAttentionInput } from "@/lib/services/admin-attention-panel.query";
import { detectAttention } from "@/lib/services/admin-attention-panel";
import { defineModule, defineRoute } from "../../module";
import { ok } from "../../types";
import { fields, optional } from "../../validation";
import { attentionEntries } from "./attention";
import { loadMetrics, loadQueues, loadTrend } from "./metrics";

const rangeDays = { "7d": 7, "30d": 30 } as const;

export const overviewModule = defineModule({
  key: "overview",
  actions: ["get"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/overview",
      action: "get",
      query: { range: optional(fields.oneOf(["7d", "30d"] as const)) },
      handler: async ({ claims, query }) => {
        const range = query.range ?? "7d";
        const now = new Date();
        const days = rangeDays[range];
        const [metrics, queues, trend, attentionInput] = await Promise.all([
          loadMetrics(days, now),
          loadQueues(),
          loadTrend(days, now),
          loadAttentionInput({ superadmin: claims.role === "superadmin" }),
        ]);
        return ok({
          range,
          generated_at: now.toISOString(),
          metrics,
          queues,
          attention: attentionEntries(detectAttention(attentionInput)),
          trend,
        });
      },
    }),
  ],
});
