export default function Loading() {
	return (
		<div aria-busy="true">
			<p className="sr-only" role="status">
				Loading
			</p>
			<div className="h-11 w-64 animate-pulse rounded-lg bg-govuk-grey-2" />
			<div className="mt-6 h-64 max-w-3xl animate-pulse rounded-2xl bg-govuk-grey-1" />
			<div className="mt-4 h-4 w-full max-w-lg animate-pulse rounded-sm bg-govuk-grey-2" />
		</div>
	);
}
