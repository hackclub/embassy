export default function Loading() {
	return (
		<div aria-busy="true">
			<p className="sr-only" role="status">
				Loading
			</p>
			<div className="mb-4 h-5 w-16 animate-pulse rounded-sm bg-govuk-grey-2" />
			<div className="mb-6">
				<div className="h-12 w-72 max-w-full animate-pulse rounded-lg bg-govuk-grey-2" />
				<div className="mt-3 h-4 w-56 animate-pulse rounded-sm bg-govuk-grey-2" />
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
				<div className="aspect-[4/3] animate-pulse rounded-2xl bg-govuk-grey-1 lg:col-span-2" />
				<div className="h-80 animate-pulse self-start rounded-2xl bg-govuk-grey-1" />
			</div>
		</div>
	);
}
