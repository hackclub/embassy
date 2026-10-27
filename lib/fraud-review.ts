export function fraudReviewMessage(title: string, shopUrl: string): string {
	return (
		`hey hey!! your project ${title} has been approved and is now in fraud review. ` +
		`looking forward to what you build next for embassy~\n` +
		`ps: we got more stuff in shop take a look: ${shopUrl}`
	);
}
