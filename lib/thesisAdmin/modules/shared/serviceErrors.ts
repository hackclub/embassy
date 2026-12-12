import { conflict, invalid, notFound, type ApiError } from "../../errors";

type Kind = "invalid" | "conflict" | "notFound";

export function apiErrorFor(kind: Kind, message: string): ApiError {
  if (kind === "invalid") return invalid(message);
  if (kind === "notFound") return notFound(message);
  return conflict(message);
}
