export default function Loading() {
	return (
		<div aria-busy="true">
			<p className="sr-only" role="status">
				Loading
			</p>
			<div className="mb-6">
				<div className="h-12 w-52 animate-pulse rounded-lg bg-govuk-grey-2" />
				<div className="mt-3 h-4 w-56 animate-pulse rounded-sm bg-govuk-grey-2" />
			</div>
			<div className="mb-8 h-11 w-full max-w-xl animate-pulse rounded-xl bg-govuk-grey-2" />
			<div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
				{[0, 1, 2, 3].map((card) => (
					<div
						key={card}
						className="h-44 animate-pulse rounded-2xl bg-govuk-grey-1"
					/>
				))}
			</div>
		</div>
	);
}
