import type { AriReviewField } from "@hackclub/ari";

export const validZineFieldKey = "valid_zine";

export function reviewMarksValidZine(
  fields: readonly AriReviewField[] | null | undefined,
): boolean {
  if (!Array.isArray(fields)) return false;
  return fields.some(
    (field) => field?.key === validZineFieldKey && field.value === true,
  );
}
