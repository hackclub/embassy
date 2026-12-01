import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import {
  buildGrantCsv,
  GrantExportError,
} from "@/lib/services/grant-export.service";
import { fulfillOrders } from "@/lib/services/fulfillment.service";
import { notifyOrdersFulfilled } from "@/lib/services/order-notify.service";
import { auditLog } from "@/lib/audit";
import { createLogger } from "@/lib/logger";

const grantLog = createLogger({ component: "grant-export" });

function dateStamp(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function POST(req: Request) {
  const actor = await getCurrentUserWithRole();
  if (!actor || !hasRole(actor.role, "SUPERADMIN")) {
    return new Response("Unauthorized", { status: 403 });
  }

  let markFulfilled = false;
  try {
    const form = await req.formData();
    markFulfilled = form.get("markFulfilled") === "1";
  } catch {
    // a body is optional; defaults apply when it is missing
  }

  let csv: string;
  let orderIds: string[];
  try {
    const outcome = await buildGrantCsv();
    csv = outcome.csv;
    orderIds = outcome.orderIds;
  } catch (err) {
    if (err instanceof GrantExportError) {
      return Response.json({ error: err.message, issues: err.issues }, { status: 400 });
    }
    throw err;
  }

  let dmQueued = 0;
  if (markFulfilled && orderIds.length > 0) {
    const { fulfilled } = await fulfillOrders(orderIds, { actorId: actor.id });
    try {
      dmQueued = (await notifyOrdersFulfilled(fulfilled)).queued;
    } catch (error) {
      grantLog.error(
        { err: error instanceof Error ? error.message : String(error) },
        "fulfilled-order DMs could not be queued",
      );
    }
  }

  const stamped = dateStamp();
  await auditLog({
    entityType: "GrantExport",
    entityId: `grant-export-${stamped}`,
    action: "GRANT_EXPORTED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { count: orderIds.length, markFulfilled, dmQueued, stamp: stamped },
    description: `Exported ${orderIds.length} card grants${
      markFulfilled ? " and marked them fulfilled" : ""
    }.`,
  });

  const filename = `card_grants_${stamped}.csv`;
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
