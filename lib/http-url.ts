import { z } from "zod";
import { isPubliclyRoutableHost } from "@/lib/public-host";

/**
 * The one http(s) URL check the project forms and the submission flow share.
 * Deliberately strict: credentials in the URL and private hosts are refused,
 * so a maker can't smuggle either into a saved project.
 */
export const httpUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL (start with https://)")
  .max(500, "URL is too long")
  .refine(
    (v) => v.startsWith("https://") || v.startsWith("http://"),
    "Only http(s) links are allowed",
  )
  .refine((v) => !hasUrlCredentials(v), "Remove the username:password@ from the URL")
  .refine((v) => isPubliclyRoutableHost(hostOf(v)), "That address isn't reachable from the public internet");

function hasUrlCredentials(value: string): boolean {
  try {
    const u = new URL(value);
    return Boolean(u.username || u.password);
  } catch {
    return false;
  }
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname;
  } catch {
    return "";
  }
}
