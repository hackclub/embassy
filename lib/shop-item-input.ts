import { z } from "zod";

export const httpImageUrl = z
  .string()
  .trim()
  .max(2000, "Image URL is too long")
  .refine((value) => {
    try {
      const { protocol } = new URL(value);
      return protocol === "http:" || protocol === "https:";
    } catch {
      return false;
    }
  }, "Image URL must start with http:// or https://");

export const nonNegativeStock = z.int().min(0, "Stock can't be negative");
