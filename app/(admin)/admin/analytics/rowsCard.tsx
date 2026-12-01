import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle
} from "@/components/ui/card";

export type Row = {
	label: string;
	value: string;
	hint?: string;
};

export default function RowsCard({
	title,
	description,
	rows
}: {
	title: string;
	description: string;
	rows: Row[];
}) {
	return (
		<Card className="h-full">
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<CardDescription>{description}</CardDescription>
			</CardHeader>
			<CardContent className="divide-y divide-border">
				{rows.map((row) => (
					<div
						key={row.label}
						className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
					>
						<div className="min-w-0">
							<p className="truncate text-sm">{row.label}</p>
							{row.hint && (
								<p className="truncate text-xs text-muted-foreground">{row.hint}</p>
							)}
						</div>
						<p className="shrink-0 text-lg font-medium tabular-nums">{row.value}</p>
					</div>
				))}
			</CardContent>
		</Card>
	);
}
