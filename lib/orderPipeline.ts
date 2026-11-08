import { ORDER_TRANSITIONS, getTransitionLabel } from "@/lib/constants";

export type OrderStateCount = { state: string; count: number };

export type OrderPipeline = {
  total: number;
  open: number;
  awaitingRecipient: number;
  errored: number;
  delivered: number;
  stages: { state: string; label: string; count: number }[];
};

const closedStates = new Set<string>(["DELIVERED", "CANCELLED"]);

export function summariseOrderPipeline(
  counts: readonly OrderStateCount[],
): OrderPipeline {
  const countByState = new Map(counts.map(({ state, count }) => [state, count]));
  const countOf = (state: string) => countByState.get(state) ?? 0;

  const stages = ORDER_TRANSITIONS.map((state) => ({
    state,
    label: getTransitionLabel(state),
    count: countOf(state),
  })).filter((stage) => stage.count > 0);

  const total = stages.reduce((sum, stage) => sum + stage.count, 0);
  const closed = stages
    .filter((stage) => closedStates.has(stage.state))
    .reduce((sum, stage) => sum + stage.count, 0);

  return {
    total,
    open: total - closed,
    awaitingRecipient: countOf("AWAITING_RECIPIENT_DETAILS"),
    errored: countOf("ERROR"),
    delivered: countOf("DELIVERED"),
    stages,
  };
}
