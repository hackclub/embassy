import { mock } from "bun:test";

mock.module("next/cache", () => ({
  unstable_cache: <T,>(fn: T) => fn,
  unstable_noStore: () => undefined,
  revalidatePath: () => undefined,
  revalidateTag: () => undefined,
}));
