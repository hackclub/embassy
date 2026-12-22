export default function Loading() {
	return (
		<div aria-busy="true">
			<p className="sr-only" role="status">
				Loading
			</p>
			<header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
				<div className="min-w-0">
					<div className="h-12 w-44 animate-pulse rounded-lg bg-govuk-grey-2" />
					<div className="mt-3 h-4 w-64 animate-pulse rounded-sm bg-govuk-grey-2" />
				</div>
				<div className="h-10 w-28 animate-pulse rounded-md bg-govuk-grey-2" />
			</header>
			<div className="mb-8 h-11 w-full max-w-xl animate-pulse rounded-xl bg-govuk-grey-2" />
			<div className="mb-6 flex gap-2 overflow-hidden pb-2">
				{[0, 1, 2].map((chip) => (
					<div
						key={chip}
						className="h-11 w-24 shrink-0 animate-pulse rounded-full bg-govuk-grey-2"
					/>
				))}
			</div>
			<div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
				{[0, 1, 2, 3].map((card) => (
					<div
						key={card}
						className="h-64 animate-pulse rounded-2xl bg-govuk-grey-1"
					/>
				))}
			</div>
		</div>
	);
}
