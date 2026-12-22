"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { shopTermsVersion } from "@/lib/shop-terms";

export type ShopTermsState = { error?: string };

export async function acceptShopTermsAction(
  _prev: ShopTermsState,
  formData: FormData,
): Promise<ShopTermsState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me/shop");
  if (formData.get("agree") !== "on") {
    return { error: "Tick the box to agree to the shop terms." };
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { shopTermsVersion, shopTermsAcceptedAt: new Date() },
  });
  revalidatePath("/me/shop");
  revalidatePath("/me/gift", "layout");
  return {};
}
