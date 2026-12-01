import { fetchWithTimeout } from "@/lib/http";

const hcbApi = "https://hcb.hackclub.com/api/v3";
const pageSize = 100;
const maxPages = 50;

export type HcbTransaction = {
  id: string;
  amountCents: number;
  memo: string;
  date: string;
  type: string;
  pending: boolean;
  receiptMissing: boolean;
  url: string;
};

export type HcbOrganization = {
  balanceCents: number;
  totalRaisedCents: number;
};

export function hcbOrgSlug(): string | null {
  const slug = (process.env.HCB_ORG_SLUG ?? "").trim();
  return slug && /^[a-z0-9-]+$/i.test(slug) ? slug : null;
}

export function hcbOrgUrl(): string | null {
  const slug = hcbOrgSlug();
  return slug ? `https://hcb.hackclub.com/${slug}` : null;
}

async function hcbGet(path: string): Promise<unknown> {
  const response = await fetchWithTimeout(`${hcbApi}${path}`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HCB ${response.status}: ${response.statusText}`);
  return response.json();
}

type RawTransaction = {
  id?: unknown;
  amount_cents?: unknown;
  memo?: unknown;
  date?: unknown;
  type?: unknown;
  pending?: unknown;
  receipts?: { missing?: unknown };
};

export function parseHcbTransaction(raw: RawTransaction, slug: string): HcbTransaction | null {
  if (typeof raw.id !== "string" || typeof raw.amount_cents !== "number") return null;
  if (typeof raw.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) return null;
  return {
    id: raw.id,
    amountCents: Math.trunc(raw.amount_cents),
    memo: typeof raw.memo === "string" && raw.memo.trim() ? raw.memo.trim() : "(no memo)",
    date: raw.date,
    type: typeof raw.type === "string" ? raw.type : "unknown",
    pending: raw.pending === true,
    receiptMissing: raw.receipts?.missing === true,
    url: `https://hcb.hackclub.com/${slug}/transactions/${encodeURIComponent(raw.id)}`,
  };
}

export async function fetchHcbOrganization(slug: string): Promise<HcbOrganization> {
  const data = (await hcbGet(`/organizations/${slug}`)) as {
    balances?: { balance_cents?: unknown; total_raised?: unknown };
  };
  const balance = data.balances?.balance_cents;
  const raised = data.balances?.total_raised;
  return {
    balanceCents: typeof balance === "number" ? balance : 0,
    totalRaisedCents: typeof raised === "number" ? raised : 0,
  };
}

export async function fetchHcbTransactions(slug: string): Promise<HcbTransaction[]> {
  const transactions: HcbTransaction[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const batch = await hcbGet(
      `/organizations/${slug}/transactions?per_page=${pageSize}&page=${page}`,
    );
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const raw of batch) {
      const parsed = parseHcbTransaction(raw as RawTransaction, slug);
      if (parsed) transactions.push(parsed);
    }
    if (batch.length < pageSize) break;
  }
  return transactions;
}
