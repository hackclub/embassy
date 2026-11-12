"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import {
  createHomeBanner,
  deleteHomeBanner,
  HomePageError,
  setProjectPinned,
  updateHomeBanner,
} from "@/lib/services/homePage.service";
import type {
  HomeBannerInput,
  HomePageActor,
} from "@/lib/services/homePage.service";

export type HomePageFormState = { error?: string; ok?: string } | undefined;

async function requireAdmin(): Promise<HomePageActor | null> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/home");
  if (!hasRole(actor.role, "ADMIN")) return null;
  return actor;
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof HomePageError ? err.message : fallback;
}

function revalidateHome(): void {
  revalidatePath("/admin/home");
  revalidatePath("/me");
}

export async function upsertHomeBannerAction(
  _prev: HomePageFormState,
  formData: FormData,
): Promise<HomePageFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const bannerId = text(formData.get("bannerId")).trim();
  const input = {
    title: text(formData.get("title")),
    body: text(formData.get("body")),
    tone: text(formData.get("tone")) as HomeBannerInput["tone"],
    linkUrl: text(formData.get("linkUrl")),
    linkLabel: text(formData.get("linkLabel")),
    isActive: formData.get("isActive") === "on",
  };

  try {
    if (bannerId) {
      await updateHomeBanner(actor, bannerId, input);
    } else {
      await createHomeBanner(actor, input);
    }
  } catch (err) {
    return { error: errorMessage(err, "Couldn't save the banner. Try again.") };
  }

  revalidateHome();
  return { ok: bannerId ? "Banner updated." : "Banner created." };
}

export async function deleteHomeBannerAction(
  _prev: HomePageFormState,
  formData: FormData,
): Promise<HomePageFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const bannerId = text(formData.get("bannerId")).trim();
  if (!bannerId) return { error: "Couldn't work out which banner to delete." };

  try {
    const result = await deleteHomeBanner(actor, bannerId);
    revalidateHome();
    return { ok: `Deleted "${result.title}".` };
  } catch (err) {
    return {
      error: errorMessage(err, "Couldn't delete the banner. Try again."),
    };
  }
}

export async function setProjectPinnedAction(
  _prev: HomePageFormState,
  formData: FormData,
): Promise<HomePageFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const projectId = text(formData.get("projectId")).trim();
  if (!projectId) return { error: "Couldn't work out which project to pin." };
  const pinned = formData.get("pinned") === "true";

  try {
    const result = await setProjectPinned(actor, projectId, pinned);
    revalidateHome();
    revalidatePath(`/admin/projects/${projectId}`);
    return {
      ok: `"${result.title}" is ${result.isPinned ? "pinned to" : "no longer pinned to"} the home page.`,
    };
  } catch (err) {
    return { error: errorMessage(err, "Couldn't change the pin. Try again.") };
  }
}
