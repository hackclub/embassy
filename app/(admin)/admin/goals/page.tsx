import PageHeader from "@/components/console/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { AdminGoal } from "@/lib/communityGoalTypes";
import { requireAdminPage } from "@/lib/guards";
import {
  listAdminGoals,
  listGoalItems,
} from "@/lib/services/communityGoal.service";
import CreateGoalForm from "./CreateGoalForm";
import {
  CancelGoalButton,
  EditGoalForm,
  OpenItemAgainButton,
  TakeOutOfShopButton,
} from "./GoalControls";

function GoalRow({ goal }: { goal: AdminGoal }) {
  const open = goal.state === "upcoming" || goal.state === "running";
  const missedAndListed =
    goal.state === "missed" && goal.itemId && goal.itemIsActive;
  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">{goal.title}</p>
        <Badge variant={open ? "default" : "outline"}>{goal.state}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {goal.itemName ?? "no shop item"} ·{" "}
        {Math.floor(goal.totalSeconds / 3600)} of {goal.targetHours} hours
        logged ·{" "}
        {goal.targetShippedHours !== null &&
          `${Math.floor(goal.shippedSeconds / 3600)} of ${goal.targetShippedHours} hours shipped · `}
        {goal.startsOn} to {goal.endsOn} · by {goal.createdByName}
      </p>
      {goal.state === "reached" && (
        <p className="text-sm">
          {goal.itemId ? "The item is saved." : "The goal was reached."}
        </p>
      )}
      {goal.state === "missed" && (
        <p className="text-sm">
          {missedAndListed
            ? `The goal was missed. The item is still in the shop${goal.locksItem ? ", but locked," : ""} until you take it out. Hours can arrive late, so wait a day first.`
            : goal.itemId
              ? "The goal was missed. The item is not in the shop."
              : "The goal was missed. You decide what happens next."}
        </p>
      )}
      {open && goal.locksItem && (
        <p className="text-sm">
          The item is locked from the start day until the goal is reached.
        </p>
      )}
      {missedAndListed && <TakeOutOfShopButton id={goal.id} />}
      {missedAndListed && goal.locksItem && <OpenItemAgainButton id={goal.id} />}
      {open && (
        <>
          <EditGoalForm goal={goal} />
          <CancelGoalButton id={goal.id} title={goal.title} />
        </>
      )}
    </li>
  );
}

export default async function GoalsPage() {
  const actor = await requireAdminPage();
  const [goals, items] = await Promise.all([
    listAdminGoals(actor.role),
    listGoalItems(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Community goals"
        description="Makers code together to keep a shop item, or for anything else you name. Nothing is removed by itself: if a goal is missed you decide what happens. Days are UTC."
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New goal</CardTitle>
            <CardDescription>
              Only one goal can be upcoming or running.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CreateGoalForm
              items={items}
              today={new Date().toISOString().slice(0, 10)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Goals</CardTitle>
          </CardHeader>
          <CardContent>
            {goals.length === 0 ? (
              <p className="text-sm text-muted-foreground">No goals yet.</p>
            ) : (
              <ol className="divide-y">
                {goals.map((goal) => (
                  <GoalRow key={goal.id} goal={goal} />
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
