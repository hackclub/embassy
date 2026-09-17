import { prisma } from "../prisma";
import type { OrderTransition, OrderStatus, EventType } from "../../generated/prisma/enums";
import type { ActorType } from "../../generated/prisma/enums";
import { Prisma } from "../../generated/prisma/client";

export interface UpdateOrderStateInput {
  orderId: string;
  newState: OrderTransition;
  actor: string;
  actorType: ActorType;
  description?: string;
  status?: OrderStatus;
}

// linear pipeline; CANCELLED/ERROR reachable from any non-terminal state
const LINEAR_FLOW: OrderTransition[] = [
  "AWAITING_RECIPIENT_DETAILS",
  "RECIPIENT_DETAILS_RECEIVED",
  "DRAFTING",
  "DRAFT_READY",
  "SENT_TO_HQ",
  "RECEIVED_FROM_HQ",
  "SHIPPING",
  "DELIVERED",
];

const TERMINAL = new Set<OrderTransition>(["CANCELLED", "ERROR"]);

export function isValidOrderTransition(
  from: OrderTransition,
  to: OrderTransition
): boolean {
  if (from === to) return false;
  // Delivered is final; cancelled/errored can only recover to intake.
  if (from === "DELIVERED") return false;
  if (TERMINAL.has(from)) return to === "RECIPIENT_DETAILS_RECEIVED";
  if (TERMINAL.has(to)) return true;
  const fromIdx = LINEAR_FLOW.indexOf(from);
  const toIdx = LINEAR_FLOW.indexOf(to);
  if (fromIdx === -1 || toIdx === -1) return false;
  return toIdx === fromIdx + 1;
}

export class InvalidOrderTransitionError extends Error {
  constructor(from: OrderTransition, to: OrderTransition) {
    super(`Invalid order transition: ${from} -> ${to}`);
    this.name = "InvalidOrderTransitionError";
  }
}

export async function updateOrderState(input: UpdateOrderStateInput) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.passportOrder.findUnique({
      where: { id: input.orderId },
      select: { currentState: true, status: true },
    });

    if (!order) throw new Error("Order not found");
    if (!isValidOrderTransition(order.currentState, input.newState)) {
      throw new InvalidOrderTransitionError(order.currentState, input.newState);
    }

    const previousState = order.currentState;
    const status = input.status ?? order.status;

    // Compare-and-set: another writer must not invalidate the transition we
    // just checked or have its status silently overwritten.
    const updated = await tx.passportOrder.updateMany({
      where: { id: input.orderId, currentState: previousState, status: order.status },
      data: { currentState: input.newState, status },
    });
    if (updated.count !== 1) {
      throw new Error("Order changed while updating its state. Try again.");
    }

    await tx.orderEvent.create({
      data: {
        orderId: input.orderId,
        eventType: "STATUS_CHANGED",
        status,
        previousState,
        newState: input.newState,
        actor: input.actor,
        actorType: input.actorType,
        description: input.description ?? `State changed from ${previousState} to ${input.newState}`,
        metadata: Prisma.JsonNull,
      },
    });

    return { previousState, newState: input.newState };
  });
}

export async function createOrderEvent(input: {
  orderId: string;
  eventType: EventType;
  status?: OrderStatus | null;
  previousState?: OrderTransition | null;
  newState: OrderTransition;
  actor: string;
  actorType: ActorType;
  description?: string;
  metadata?: Record<string, unknown>;
}) {
  return prisma.orderEvent.create({
    data: {
      orderId: input.orderId,
      eventType: input.eventType,
      status: input.status ?? null,
      previousState: input.previousState ?? null,
      newState: input.newState,
      actor: input.actor,
      actorType: input.actorType,
      description: input.description,
      metadata: (input.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
    },
  });
}
