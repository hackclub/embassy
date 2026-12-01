"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { createMcpToken, revokeMcpToken } from "@/lib/mcp/token-service";
import type { McpTokenActor } from "@/lib/mcp/token-service";
import type { McpScope } from "@/lib/mcp/shared";

export type McpTokenFormState =
  | {
      error?: string;
      ok?: string;
      token?: {
        plaintext: string;
        name: string;
        scopes: string[];
        expiresAt: string;
      };
    }
  | undefined;

async function requireAdmin(): Promise<McpTokenActor | null> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/mcp");
  if (!hasRole(actor.role, "ADMIN")) return null;
  return { id: actor.id, role: actor.role };
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export async function createMcpTokenAction(
  _prev: McpTokenFormState,
  formData: FormData,
): Promise<McpTokenFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const name = String(formData.get("name") ?? "").trim();
  const expiresInDays = Number.parseInt(
    String(formData.get("expiresInDays") ?? "30"),
    10,
  );
  const scopes: McpScope[] = ["admin:read"];
  if (formData.get("canWrite") === "on") scopes.push("admin:write");

  try {
    const created = await createMcpToken(actor, {
      name,
      scopes,
      expiresInDays,
    });
    revalidatePath("/admin/mcp");
    return {
      ok: "Token created.",
      token: {
        plaintext: created.token,
        name: created.name,
        scopes: created.scopes,
        expiresAt: created.expiresAt.toISOString(),
      },
    };
  } catch (err) {
    return { error: errorMessage(err, "Couldn't create the token.") };
  }
}

export async function revokeMcpTokenAction(
  _prev: McpTokenFormState,
  formData: FormData,
): Promise<McpTokenFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const tokenId = String(formData.get("tokenId") ?? "").trim();
  if (!tokenId) return { error: "Couldn't work out which token to revoke." };

  try {
    await revokeMcpToken(actor, tokenId);
    revalidatePath("/admin/mcp");
    return { ok: "Token revoked." };
  } catch (err) {
    return { error: errorMessage(err, "Couldn't revoke the token.") };
  }
}
