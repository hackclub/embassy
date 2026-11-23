import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { ledgerCsv } from "@/lib/userLedger";
import { loadUserLedger } from "@/lib/services/userLedger.service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentUserWithRole();
  if (!actor || !hasRole(actor.role, "ADMIN")) {
    return new Response("Unauthorized", { status: 403 });
  }

  const { id } = await params;
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (!target) return new Response("Not found", { status: 404 });

  const transactions = await loadUserLedger(target.id);

  await auditLog({
    entityType: "User",
    entityId: target.id,
    action: "LEDGER_EXPORTED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { rows: transactions.length },
    description: `Exported a stamp ledger with ${transactions.length} rows.`,
  });

  const exportedOn = new Date().toISOString().slice(0, 10);
  return new Response(ledgerCsv(transactions), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="stamp_ledger_${target.id}_${exportedOn}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
