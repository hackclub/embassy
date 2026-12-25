type Row = Record<string, unknown>;

export const tables: Record<string, Row[]> = {};
let nextId = 0;

function matches(row: Row, where: Row): boolean {
	return Object.entries(where).every(([key, wanted]) => {
		// compound unique keys arrive as one nested object
		if (key.includes("_")) return matches(row, wanted as Row);
		if (wanted && typeof wanted === "object") {
			const rule = wanted as { gte?: number; not?: unknown; in?: unknown[] };
			if (rule.gte !== undefined) return (row[key] as number) >= rule.gte;
			if (rule.in) return rule.in.includes(row[key]);
			if ("not" in rule) return row[key] !== rule.not;
		}
		return row[key] === wanted;
	});
}

function apply(row: Row, data: Row): void {
	for (const [key, value] of Object.entries(data)) {
		const step = value as { increment?: number; decrement?: number } | null;
		if (step?.increment !== undefined) row[key] = (row[key] as number) + step.increment;
		else if (step?.decrement !== undefined) row[key] = (row[key] as number) - step.decrement;
		else if (value !== undefined) row[key] = value;
	}
}

export const rows = (name: string) => (tables[name] ??= []);
export const byId = (name: string, id: unknown) => rows(name).find((row) => row.id === id);

function related(name: string, row: Row): Row {
	const item = byId("shopItem", row.itemId);
	if (name === "shopItem") return { ...row, regionPrices: [] };
	if (name === "shopGift") return { ...row, item, sender: byId("user", row.senderId) };
	return { ...row, item };
}

const defaults: Record<string, Row> = {
	shopGift: { redeemedAt: null, canceledAt: null, shopOrderId: null, onceKey: null }
};

function model(name: string) {
	const all = (where: Row = {}) => rows(name).filter((row) => matches(row, where));
	const read = async ({ where }: { where: Row }) => {
		const row = all(where)[0];
		return row ? related(name, row) : null;
	};
	return {
		findUnique: read,
		findUniqueOrThrow: read,
		findMany: async ({ where }: { where?: Row }) => all(where).map((row) => related(name, row)),
		count: async ({ where }: { where: Row }) => all(where).length,
		aggregate: async ({ where }: { where: Row }) => ({
			_sum: { quantity: all(where).reduce((sum, row) => sum + (row.quantity as number), 0) }
		}),
		create: async ({ data }: { data: Row }) => {
			const row = { ...defaults[name], ...data, id: data.id ?? `${name}${++nextId}` };
			rows(name).push(row);
			return { ...row };
		},
		update: async ({ where, data }: { where: Row; data: Row }) => {
			const row = all(where)[0];
			if (!row) throw new Error(`missing ${name}`);
			apply(row, data);
			return { ...row };
		},
		updateMany: async ({ where, data }: { where: Row; data: Row }) => {
			const found = all(where);
			for (const row of found) apply(row, data);
			return { count: found.length };
		},
		deleteMany: async () => ({ count: 0 })
	};
}

const client: Record<string, unknown> = {
	$executeRaw: async () => 0,
	$queryRaw: async () => [],
	communityGoal: { count: async () => 0 }
};
for (const name of [
	"user",
	"shopItem",
	"shopGift",
	"shopOrder",
	"creditTransaction",
	"passportOrder",
	"project",
	"submission",
	"mcpToken",
	"mcpOAuthRefreshToken",
	"session"
]) {
	client[name] = model(name);
}

export const memoryPrisma = {
	...client,
	$transaction: async (run: (tx: typeof client) => Promise<unknown>) => {
		const snapshot = structuredClone(tables);
		try {
			return await run(client);
		} catch (error) {
			for (const name of Object.keys(tables)) {
				tables[name]!.splice(0, Infinity, ...(snapshot[name] ?? []));
			}
			throw error;
		}
	}
};
