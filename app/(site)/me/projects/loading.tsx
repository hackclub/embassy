export default function Loading() {
	return (
		<div aria-busy="true">
			<p className="sr-only" role="status">
				Loading
			</p>
			<div className="mb-8 h-11 w-full max-w-xl animate-pulse rounded-xl bg-govuk-grey-2" />
			<div className="mb-6 h-12 w-52 animate-pulse rounded-lg bg-govuk-grey-2" />
			<div className="grid min-w-0 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
				{[0, 1, 2, 3].map((card) => (
					<div
						key={card}
						className="h-48 animate-pulse rounded-md bg-govuk-grey-1"
					/>
				))}
			</div>
		</div>
	);
}
