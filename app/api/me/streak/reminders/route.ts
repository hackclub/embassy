import { NextResponse } from "next/server";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let enabled: unknown;
  try {
    enabled = (await request.json()).enabled;
  } catch {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (typeof enabled !== "boolean") {
    return NextResponse.json(
      { error: "enabled must be a boolean" },
      { status: 400 },
    );
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { streakRemindersEnabled: enabled },
    select: { streakRemindersEnabled: true },
  });
  return NextResponse.json({ enabled: updated.streakRemindersEnabled });
}
