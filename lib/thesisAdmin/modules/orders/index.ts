import { defineModule } from "../../module";
import { actionRoutes } from "./actionRoutes";
import { readRoutes } from "./readRoutes";

export const ordersModule = defineModule({
  key: "orders",
  actions: [
    "list",
    "get",
    "fulfil",
    "fulfil_bulk",
    "ship",
    "grant",
    "reopen",
    "refund",
    "grants_export",
    "fulfilment",
    "window",
    "proof",
  ],
  superadminActions: ["refund", "grants_export", "fulfilment"],
  queues: ["manual", "grants", "passports"],
  routes: [...readRoutes, ...actionRoutes],
});
