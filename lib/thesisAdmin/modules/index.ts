import type { AdminModule } from "../module";
import { budgetModule } from "./budget";
import { ordersModule } from "./orders";
import { shopModule } from "./shop";

export const adminModules: readonly AdminModule[] = [
  shopModule,
  ordersModule,
  budgetModule,
];
