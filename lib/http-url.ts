import { z } from "zod";
import { isPubliclyRoutableHost } from "@/lib/public-host";

function normalizeScheme(value: string): string {
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  const scheme = match?.[1];
  if (!scheme) return value;
  return `${scheme.toLowerCase()}:${value.slice(match[0].length)}`;
}

export const httpUrlSchema = z
  .string()
  .trim()
  .transform(normalizeScheme)
  .pipe(
    z
      .string()
      .url("Enter a valid URL (start with https://)")
      .max(500, "URL is too long")
      .refine(
        (v) => v.startsWith("https://") || v.startsWith("http://"),
        "Only http(s) links are allowed",
      )
      .refine((v) => !hasUrlCredentials(v), "Remove the username:password@ from the URL")
      .refine(
        (v) => isPubliclyRoutableHost(hostOf(v)),
        "That address isn't reachable from the public internet",
      ),
  );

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