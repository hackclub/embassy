import type { AdminModule } from "../module";
import { activityModule } from "./activity";
import { analyticsModule } from "./analytics";
import { budgetModule } from "./budget";
import { mcpTokensModule } from "./mcpTokens";
import { ordersModule } from "./orders";
import { overviewModule } from "./overview";
import { projectsModule } from "./projects";
import { reconcileModule } from "./reconcile";
import { reviewHistoryModule } from "./reviewHistory";
import { sessionsModule } from "./sessions";
import { settingsModule } from "./settings";
import { shopModule } from "./shop";
import { teamModule } from "./team";
import { usersModule } from "./users";

export const adminModules: readonly AdminModule[] = [
  overviewModule,
  usersModule,
  projectsModule,
  activityModule,
  teamModule,
  settingsModule,
  sessionsModule,
  mcpTokensModule,
  analyticsModule,
  shopModule,
  ordersModule,
  budgetModule,
  reviewHistoryModule,
  reconcileModule,
];
