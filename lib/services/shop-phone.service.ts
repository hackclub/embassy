import { prisma } from "@/lib/prisma";
import { decryptPIIFields, encryptPII } from "@/lib/encryption";
import { pickShippingPhone, type ShippingPhoneChoice } from "@/lib/phone-number";

export async function readStoredPhoneNumber(userId: string): Promise<string | null> {
	const row = await prisma.user.findUnique({
		where: { id: userId },
		select: { phoneNumber: true }
	});
	if (!row?.phoneNumber) return null;
	const open = await decryptPIIFields(row, ["phoneNumber"] as const);
	return open.phoneNumber;
}

export async function resolveShippingPhone(
	userId: string,
	submitted: string | null | undefined
): Promise<ShippingPhoneChoice> {
	return pickShippingPhone(submitted, await readStoredPhoneNumber(userId));
}

export async function saveUserPhoneNumber(
	client: Pick<typeof prisma, "user">,
	userId: string,
	phoneNumber: string
): Promise<void> {
	await client.user.update({
		where: { id: userId },
		data: { phoneNumber: await encryptPII(phoneNumber) }
	});
}
