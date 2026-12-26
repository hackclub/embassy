import { cookies } from "next/headers";
import { addressHeldCookie, addressHeldMessage } from "@/lib/shopAddressHeld";
import MeNotice from "../MeNotice";

export default async function AddressHeldNotice() {
	if (!(await cookies()).get(addressHeldCookie)) return null;
	return <MeNotice title="Address not changed" text={addressHeldMessage} alert />;
}
