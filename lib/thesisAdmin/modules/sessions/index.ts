import { performMassSignOut } from "@/app/(admin)/admin/sessions/revokeSessions";
import { invalid } from "../../errors";
import { defineModule, defineRoute } from "../../module";
import { forbidden } from "../../errors";
import { apiServiceActor } from "../../serviceActor";
import { ok } from "../../types";
import { fields } from "../../validation";
import { apiErrorFor } from "../shared/serviceErrors";

export const sessionsModule = defineModule({
  key: "sessions",
  actions: ["revoke_all"],
  superadminActions: ["revoke_all"],
  routes: [
    defineRoute({
      method: "POST",
      pattern: "/sessions/revoke_all",
      action: "revoke_all",
      minRole: "superadmin",
      body: { confirmation: fields.string({ max: 200 }) },
      handler: async (context) => {
        const actor = await apiServiceActor(context);
        const result = await performMassSignOut(
          {
            id: actor.auditActor,
            email: context.claims.actor,
            role: "SUPERADMIN",
            actorType: "API",
            auditExtra: actor.auditExtra,
          },
          context.body.confirmation,
        );
        if ("error" in result) {
          if (result.kind === "forbidden") throw forbidden(result.error);
          if (result.kind === "invalid") {
            throw invalid(result.error, "confirmation");
          }
          throw apiErrorFor("conflict", result.error);
        }
        return ok({ revoked_at: result.at });
      },
    }),
  ],
});
