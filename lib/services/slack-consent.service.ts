import { auditLogSafe } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export async function setSlackConsent(
	userId: string,
	consent: "ALLOWED" | "DENIED",
	source: string,
	options?: { clearUnreachable?: boolean },
): Promise<void> {
	const before = await prisma.user.findUnique({
		where: { id: userId },
		select: { slackDmConsent: true },
	});
	if (before?.slackDmConsent === consent) return;

	await prisma.user.update({
		where: { id: userId },
		data: {
			slackDmConsent: consent,
			slackDmConsentAt: new Date(),
			slackDmConsentSource: source,
			...(options?.clearUnreachable
				? { slackUnreachableAt: null, slackUnreachableReason: null }
				: {}),
		},
	});

	await auditLogSafe({
		entityType: "User",
		entityId: userId,
		action: "SLACK_DM_CONSENT_CHANGED",
		actor: userId,
		actorType: "RECIPIENT",
		beforeValue: { consent: before?.slackDmConsent ?? null },
		afterValue: { consent, source },
		description: `Slack DM consent set to ${consent} via ${source}`,
	});
}
