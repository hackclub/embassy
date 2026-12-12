import type { AdminModule } from "../module";
import { activityModule } from "./activity";
import { analyticsModule } from "./analytics";
import { journalsModule } from "./journals";
import { mcpTokensModule } from "./mcpTokens";
import { overviewModule } from "./overview";
import { projectsModule } from "./projects";
import { sessionsModule } from "./sessions";
import { settingsModule } from "./settings";
import { teamModule } from "./team";
import { usersModule } from "./users";

export const adminModules: readonly AdminModule[] = [
  overviewModule,
  usersModule,
  projectsModule,
  journalsModule,
  activityModule,
  teamModule,
  settingsModule,
  sessionsModule,
  mcpTokensModule,
  analyticsModule,
];
