export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function itemSlugs(items: { id: string; name: string }[]): Map<string, string> {
  const uses = new Map<string, number>();
  for (const { name } of items) uses.set(slugify(name), (uses.get(slugify(name)) ?? 0) + 1);
  return new Map(
    items.map(({ id, name }) => {
      const slug = slugify(name);
      if (!slug) return [id, id];
      return [id, uses.get(slug) === 1 ? slug : `${slug}-${id.slice(-6)}`];
    }),
  );
}
