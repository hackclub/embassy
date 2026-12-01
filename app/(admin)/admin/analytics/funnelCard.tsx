import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";
import { formatCount, percentLabel, type FunnelStep } from "@/lib/analytics";

export default function FunnelCard({
	steps,
	title = "From signup to passport",
	description = "Each bar is a share of everyone who signed up. The right column is the drop from the step above."
}: {
	steps: FunnelStep[];
	title?: string;
	description?: string;
}) {
	const firstCount = steps[0]?.count ?? 0;

	return (
		<Card className="h-full">
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<CardDescription>{description}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				{steps.map((step, index) => (
					<div key={step.label} className="space-y-1">
						<div className="flex items-baseline justify-between gap-3 text-sm">
							<span className="min-w-0 truncate">
								{step.label}
								<span className="ml-2 text-xs text-muted-foreground">
									{percentLabel(step.count, firstCount)}
								</span>
							</span>
							<span className="shrink-0 tabular-nums text-muted-foreground">
								{index === 0
									? "—"
									: percentLabel(step.count, steps[index - 1]?.count ?? 0)}
							</span>
							<span className="w-16 shrink-0 text-right font-medium tabular-nums">
								{formatCount(step.count)}
							</span>
						</div>
						<div className="h-2 overflow-hidden rounded-full bg-muted">
							<div
								className="h-full rounded-full bg-emerald-500"
								style={{ width: `${Math.max(step.share * 100, step.count > 0 ? 1 : 0)}%` }}
							/>
						</div>
					</div>
				))}
			</CardContent>
		</Card>
	);
}
