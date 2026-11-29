import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const settingsId = "default";

type SettingsReader = Pick<Prisma.TransactionClient, "appSetting">;

export async function getZineBonusEnabled(client: SettingsReader = prisma): Promise<boolean> {
  const row = await client.appSetting.findUnique({
    where: { id: settingsId },
    select: { zineBonusEnabled: true },
  });
  return row?.zineBonusEnabled ?? true;
}

export async function setZineBonusEnabled(
  enabled: boolean,
  client: SettingsReader = prisma,
): Promise<void> {
  await client.appSetting.upsert({
    where: { id: settingsId },
    create: { id: settingsId, zineBonusEnabled: enabled },
    update: { zineBonusEnabled: enabled },
  });
}
