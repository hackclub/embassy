type Row = Record<string, unknown>;

function isPlainObject(value: unknown): value is Row {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

const filterKeys = new Set([
  "in",
  "notIn",
  "not",
  "gte",
  "lte",
  "gt",
  "lt",
  "equals",
  "contains",
  "mode",
]);

function compare(actual: unknown, filter: Row): boolean {
  if ("equals" in filter) {
    // like postgres, a null never equals anything, even case-insensitively
    const fold = (value: unknown) =>
      filter.mode === "insensitive" && typeof value === "string"
        ? value.toLowerCase()
        : value;
    if (actual === null || fold(actual) !== fold(filter.equals)) return false;
  }
  if ("in" in filter && !(filter.in as unknown[]).includes(actual))
    return false;
  if (
    "notIn" in filter &&
    (actual === null || (filter.notIn as unknown[]).includes(actual))
  )
    return false;
  if ("not" in filter) {
    const not = filter.not;
    if (isPlainObject(not) ? compare(actual, not) : actual === not)
      return false;
  }
  const time = actual instanceof Date ? actual.getTime() : (actual as number);
  const bound = (key: string) => {
    const value = filter[key];
    return value instanceof Date ? value.getTime() : (value as number);
  };
  if ("gte" in filter && !(actual !== null && time >= bound("gte")))
    return false;
  if ("lte" in filter && !(actual !== null && time <= bound("lte")))
    return false;
  if ("gt" in filter && !(actual !== null && time > bound("gt"))) return false;
  if ("lt" in filter && !(actual !== null && time < bound("lt"))) return false;
  if ("contains" in filter) {
    const needle = String(filter.contains).toLowerCase();
    if (
      !String(actual ?? "")
        .toLowerCase()
        .includes(needle)
    )
      return false;
  }
  return true;
}

// enough of prisma's where clause for the orders module: AND, OR, NOT, relations and scalar filters
export function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === "AND")
      return (value as Row[]).every((part) => matches(row, part));
    if (key === "OR")
      return (value as Row[]).some((part) => matches(row, part));
    if (key === "NOT") return !matches(row, value as Row);
    const actual = row[key];
    if (value === null) return actual === null || actual === undefined;
    if (isPlainObject(value)) {
      if (Object.keys(value).every((inner) => filterKeys.has(inner)))
        return compare(actual, value);
      return isPlainObject(actual) && matches(actual, value);
    }
    return actual === value;
  });
}

export function orderStore(rows: Row[]) {
  const calls: { name: string; args: unknown }[] = [];
  const find = (args?: { where?: Row }) =>
    rows.filter((row) => matches(row, args?.where));
  const shopOrder = {
    findUnique: async (args: { where: Row }) => {
      calls.push({ name: "findUnique", args });
      return find(args)[0] ?? null;
    },
    findFirst: async (args: { where: Row }) => {
      calls.push({ name: "findFirst", args });
      return find(args)[0] ?? null;
    },
    findMany: async (args: { where?: Row; orderBy?: unknown }) => {
      calls.push({ name: "findMany", args });
      return find(args);
    },
    count: async (args: { where?: Row }) => find(args).length,
    groupBy: async (args: { where?: Row }) => {
      const counts = new Map<string, number>();
      for (const row of find(args)) {
        const by = row.fulfilledById as string;
        counts.set(by, (counts.get(by) ?? 0) + 1);
      }
      return [...counts].map(([fulfilledById, all]) => ({
        fulfilledById,
        _count: { _all: all },
      }));
    },
    update: async (args: { where: Row; data: Row }) => {
      calls.push({ name: "update", args });
      const row = find(args)[0];
      if (!row) throw new Error("missing");
      Object.assign(row, args.data);
      return row;
    },
    updateMany: async (args: { where: Row; data: Row }) => {
      calls.push({ name: "updateMany", args });
      const hit = find(args);
      for (const row of hit) Object.assign(row, args.data);
      return { count: hit.length };
    },
  };
  return { rows, calls, shopOrder };
}
