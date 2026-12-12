import { shopRegionLabels, shopRegions } from "@/lib/shop-regions";
import { centsPerStamp } from "./currency";
import { defineRoute, type AdminModule, type AdminRoute } from "./module";
import { ok } from "./types";

export const contractVersion = "1.0";

export const piiFields = [
  "name",
  "preferred_name",
  "email",
  "phone",
  "address",
] as const;

export function buildCapabilities(modules: readonly AdminModule[]) {
  return {
    program: "embassy",
    name: "Embassy",
    contract_version: contractVersion,
    currency: {
      unit: "stamps",
      label: "stamps",
      precision: 0,
      usd_per_unit_cents: centsPerStamp,
    },
    regions: shopRegions.map((code) => ({
      code,
      label: shopRegionLabels[code],
    })),
    pii_fields: [...piiFields],
    modules: modules
      .filter((adminModule) => !adminModule.enabled || adminModule.enabled())
      .map((adminModule) => ({
        key: adminModule.key,
        actions: [...adminModule.actions],
        ...(adminModule.superadminActions?.length
          ? { superadmin: [...adminModule.superadminActions] }
          : {}),
        ...(adminModule.statuses?.length
          ? { statuses: [...adminModule.statuses] }
          : {}),
        ...(adminModule.queues?.length
          ? { queues: [...adminModule.queues] }
          : {}),
      })),
  };
}

export function capabilitiesRoute(modules: readonly AdminModule[]): AdminRoute {
  return {
    ...defineRoute({
      method: "GET",
      pattern: "/capabilities",
      action: "get",
      handler: async () => ok(buildCapabilities(modules)),
    }),
    minRole: "reviewer",
  };
}
