import { defineModule } from "../../module";
import { itemRoutes } from "./itemRoutes";
import { pricingRoutes } from "./pricingRoutes";

export const shopModule = defineModule({
  key: "shop",
  actions: [
    "list",
    "get",
    "create",
    "update",
    "delete",
    "active",
    "pinned",
    "stock",
    "regions",
    "prices_bulk",
    "categories",
  ],
  superadminActions: ["delete"],
  routes: [...itemRoutes, ...pricingRoutes],
});
