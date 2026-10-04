import { prisma } from "@/lib/prisma";
import {
  AirtableError,
  createRecords,
  deleteRecords,
  ensureTable,
  isAirtableConfigured,
  listRecords,
  updateRecords,
  type AirtableFieldSpec,
  type AirtableRecord,
} from "./airtable";

export interface MirrorTableConfig {
  table: string;
  fields: AirtableFieldSpec[];
  rows: () => Promise<Array<Record<string, unknown>>>;
  // False when rows() returns a capped window (take: N): pruning against a
  // partial read would delete real history from the mirror.
  pruneStale?: boolean;
  /**
   * Columns this run deliberately omits because `AIRTABLE_MIRROR_PII` is off.
   *
   * Omitting a column stops future writes; it does nothing about the value
   * already sitting in the base, because an Airtable PATCH that leaves a field
   * out leaves that cell untouched. `syncMirrorTable` therefore also *reads*
   * these columns and PATCHes an explicit `null` over any value it finds, so
   * flipping the flag converges the base instead of stalling at "stopped
   * adding more".
   *
   * This bounds what a flip can clean up — see the limits documented on
   * `clearedPiiCells`. It cannot recall a value that has already been read,
   * copied, exported or synced out of Airtable.
   */
  withheld?: string[];
}

const PII_COLUMNS: Record<string, string[]> = {
  // "name"/"firstName"/"lastName" left this list along with the columns
  // themselves: the Users mirror no longer carries a legal name. `displayName`
  // takes `name`'s place here so the default no-PII mirror still withholds every
  // human-readable identifier, opt-in included.
  Users: ["email", "displayName", "image", "slackId", "hcaId", "hackatimeUid", "lapseUid"],
  Orders: ["recipientName", "recipientEmail"],
  "Shop Orders": ["user"],
  // hackatimeProjects is the list of the maker's own tracked project names —
  // R6 classes "linked Hackatime projects" as Sensitive even though no single
  // name is identifying in isolation. It shipped ungated while the *uid* beside
  // it was gated, which is backwards: dropping the opaque handle while keeping
  // the readable one gives away the same linkage more legibly.
  Submissions: ["user", "noteForReviewer", "reviewedBy", "hackatimeUid", "hackatimeProjects"],
  "Credit Transactions": ["user", "description"],
  // description embeds the recipient's name/email ("Passport order created
  // for …"), so it leaks PII just like Credit Transactions.description.
  "Order Events": ["description"],
  Shipments: ["recipientEmail"],
  // errorMessage is the raw provider error, which routinely echoes the address.
  "Email Deliveries": ["recipientEmail", "errorMessage"],
  Projects: ["user", "hackatimeProjects"],
  "Journal Entries": ["user"],
  Recipients: ["email", "name"],
  "Org Members": ["user"],
};

/**
 * Whether this run mirrors PII.
 *
 * Exported so an operator surface can state the live value instead of leaving
 * the admin to guess: the flag is the only thing standing between the mirror
 * and a base full of emails, and "no way to tell" is how it stays on by
 * accident. Read at call time (not startup) precisely so it can be reported
 * truthfully — but flipping it still needs the env change to reach the process.
 */
export function mirrorPiiEnabled(): boolean {
  const v = (process.env.AIRTABLE_MIRROR_PII ?? "").trim().toLowerCase();
  return v === "true" || v === "1";
}


const id: AirtableFieldSpec = { name: "id", type: "string" };
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
const joinList = (v: string[] | null | undefined): string | null =>
  v && v.length > 0 ? v.join(", ") : null;

export const MIRROR_TABLES: MirrorTableConfig[] = [
  {
    table: "Orgs",
    fields: [
      id,
      { name: "name", type: "string" },
      { name: "slug", type: "string" },
      { name: "description", type: "string" },
      { name: "color", type: "string" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const orgs = await prisma.org.findMany({ select: { id: true, name: true, slug: true, description: true, color: true, createdAt: true, updatedAt: true } });
      return orgs.map((o) => ({ id: o.id, name: o.name, slug: o.slug, description: o.description ?? null, color: o.color ?? null, createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt) }));
    },
  },
  {
    table: "YSWSes",
    fields: [
      id,
      { name: "name", type: "string" },
      { name: "slug", type: "string" },
      { name: "isActive", type: "boolean" },
      { name: "org", type: "string" },
      { name: "apiKeyLastUsed", type: "datetime" },
      { name: "apiKeyExpiresAt", type: "datetime" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const list = await prisma.ySWS.findMany({
        select: { id: true, name: true, slug: true, isActive: true, apiKeyLastUsed: true, apiKeyExpiresAt: true, createdAt: true, updatedAt: true, org: { select: { name: true } } },
      });
      return list.map((y) => ({ id: y.id, name: y.name, slug: y.slug, isActive: y.isActive, org: y.org?.name ?? null, apiKeyLastUsed: iso(y.apiKeyLastUsed), apiKeyExpiresAt: iso(y.apiKeyExpiresAt), createdAt: iso(y.createdAt), updatedAt: iso(y.updatedAt) }));
    },
  },
  {
    table: "Users",
    fields: [
      id,
      // `displayName` only. The mirror used to carry `name`, `firstName` and
      // `lastName`, which are the HCA legal-name claims — pushed to a third
      // party and readable by everyone with the base. They are never needed
      // here: the mirror is an operational copy, and legal identity reaches
      // YSWS through the Unified submission push instead.
      { name: "displayName", type: "string" },
      { name: "email", type: "string" },
      { name: "verificationStatus", type: "string" },
      { name: "yswsEligible", type: "boolean" },
      { name: "role", type: "string" },
      { name: "slackId", type: "string" },
      { name: "hcaId", type: "string" },
      { name: "hackatimeUid", type: "string" },
      { name: "hackatimeLinkedAt", type: "datetime" },
      { name: "lapseUid", type: "string" },
      { name: "lapseLinkedAt", type: "datetime" },
      { name: "image", type: "string" },
      { name: "creditsBalance", type: "number" },
      { name: "emailVerified", type: "boolean" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const users = await prisma.user.findMany({
        select: { id: true, displayName: true, email: true, verificationStatus: true, yswsEligible: true, role: true, slackId: true, hcaId: true, hackatimeUid: true, hackatimeLinkedAt: true, lapseUid: true, lapseLinkedAt: true, image: true, creditsBalance: true, emailVerified: true, createdAt: true, updatedAt: true },
      });
      return users.map((u) => ({
        id: u.id,
        displayName: u.displayName ?? null,
        email: u.email ?? null,
        verificationStatus: u.verificationStatus ?? null,
        yswsEligible: u.yswsEligible ?? null,
        role: u.role,
        slackId: u.slackId ?? null,
        hcaId: u.hcaId ?? null,
        hackatimeUid: u.hackatimeUid ?? null,
        hackatimeLinkedAt: iso(u.hackatimeLinkedAt),
        lapseUid: u.lapseUid ?? null,
        lapseLinkedAt: iso(u.lapseLinkedAt),
        image: u.image ?? null,
        creditsBalance: u.creditsBalance,
        emailVerified: u.emailVerified !== null,
        createdAt: iso(u.createdAt),
        updatedAt: iso(u.updatedAt),
      }));
    },
  },
  {
    table: "Orders",
    fields: [
      id,
      { name: "status", type: "string" },
      { name: "currentState", type: "string" },
      { name: "totalQuantity", type: "number" },
      { name: "createdFrom", type: "string" },
      { name: "note", type: "string" },
      { name: "archivedAt", type: "datetime" },
      { name: "recipientName", type: "string" },
      { name: "recipientEmail", type: "string" },
      { name: "org", type: "string" },
      { name: "ysws", type: "string" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const orders = await prisma.passportOrder.findMany({
        select: {
          id: true, status: true, currentState: true, totalQuantity: true, createdFrom: true, note: true, archivedAt: true,
          recipientName: true, recipientEmail: true, createdAt: true, updatedAt: true,
          org: { select: { name: true } }, ysws: { select: { name: true } },
        },
      });
      return orders.map((o) => ({
        id: o.id, status: o.status, currentState: o.currentState, totalQuantity: o.totalQuantity,
        createdFrom: o.createdFrom, note: o.note ?? null, archivedAt: iso(o.archivedAt),
        recipientName: o.recipientName ?? null, recipientEmail: o.recipientEmail ?? null,
        org: o.org?.name ?? null, ysws: o.ysws?.name ?? null,
        createdAt: iso(o.createdAt), updatedAt: iso(o.updatedAt),
      }));
    },
  },
  {
    table: "Shop Items",
    fields: [
      id,
      { name: "name", type: "string" },
      { name: "description", type: "string" },
      { name: "category", type: "string" },
      { name: "price", type: "number" },
      { name: "stock", type: "number" },
      { name: "maxPerUser", type: "number" },
      { name: "isActive", type: "boolean" },
      { name: "imageUrl", type: "string" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const items = await prisma.shopItem.findMany({
        select: { id: true, name: true, description: true, category: true, price: true, stock: true, maxPerUser: true, isActive: true, imageUrl: true, createdAt: true, updatedAt: true },
      });
      return items.map((i) => ({
        id: i.id, name: i.name, description: i.description ?? null, category: i.category ?? null,
        price: i.price, stock: i.stock, maxPerUser: i.maxPerUser, isActive: i.isActive,
        imageUrl: i.imageUrl ?? null, createdAt: iso(i.createdAt), updatedAt: iso(i.updatedAt),
      }));
    },
  },
  {
    table: "Shop Orders",
    fields: [
      id,
      { name: "user", type: "string" },
      { name: "item", type: "string" },
      { name: "quantity", type: "number" },
      { name: "creditsSpent", type: "number" },
      { name: "status", type: "string" },
      { name: "note", type: "string" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.shopOrder.findMany({
        select: {
          id: true, quantity: true, creditsSpent: true, status: true, note: true, createdAt: true, updatedAt: true,
          user: { select: { name: true, email: true } }, item: { select: { name: true } },
        },
      });
      return rows.map((r) => ({
        id: r.id, user: r.user?.name ?? r.user?.email ?? null, item: r.item?.name ?? null,
        quantity: r.quantity, creditsSpent: r.creditsSpent, status: r.status, note: r.note ?? null,
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      }));
    },
  },
  {
    table: "Submissions",
    fields: [
      id,
      { name: "user", type: "string" },
      { name: "title", type: "string" },
      { name: "description", type: "string" },
      { name: "url", type: "string" },
      { name: "status", type: "string" },
      { name: "org", type: "string" },
      { name: "projectId", type: "string" },
      { name: "aiUsed", type: "boolean" },
      { name: "aiUseDeclaration", type: "string" },
      { name: "noteForReviewer", type: "string" },
      { name: "reviewedBy", type: "string" },
      { name: "reviewedAt", type: "datetime" },
      { name: "reviewReason", type: "string" },
      { name: "ariSubmissionId", type: "string" },
      { name: "ariPhase", type: "string" },
      { name: "ariDecision", type: "string" },
      { name: "ariLastSyncAt", type: "datetime" },
      { name: "ariSendError", type: "string" },
      { name: "hackatimeUid", type: "string" },
      { name: "hackatimeProjects", type: "string" },
      { name: "hackatimeHours", type: "number" },
      { name: "creditsAwarded", type: "number" },
      { name: "unifiedRecordId", type: "string" },
      { name: "unifiedSentAt", type: "datetime" },
      { name: "votes", type: "number" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.submission.findMany({
        select: {
          id: true, title: true, description: true, url: true, status: true, projectId: true,
          aiUsed: true, aiUseDeclaration: true, noteForReviewer: true,
          reviewedAt: true, reviewReason: true,
          ariSubmissionId: true, ariPhase: true, ariDecision: true, ariLastSyncAt: true, ariSendError: true,
          hackatimeSourceUid: true, hackatimeSourceProjects: true,
          hackatimeHours: true, creditsAwarded: true, createdAt: true, updatedAt: true,
          unifiedAirtableRecordId: true, unifiedSentAt: true,
          user: { select: { name: true, email: true } },
          org: { select: { name: true } },
          reviewer: { select: { name: true, email: true } },
          _count: { select: { votes: true } },
        },
      });
      return rows.map((r) => ({
        id: r.id, user: r.user?.name ?? r.user?.email ?? null, title: r.title,
        description: r.description ?? null, url: r.url ?? null,
        status: r.status, org: r.org?.name ?? null, projectId: r.projectId ?? null,
        aiUsed: r.aiUsed ?? null, aiUseDeclaration: r.aiUseDeclaration ?? null,
        noteForReviewer: r.noteForReviewer ?? null,
        reviewedBy: r.reviewer?.name ?? r.reviewer?.email ?? null,
        reviewedAt: iso(r.reviewedAt), reviewReason: r.reviewReason ?? null,
        ariSubmissionId: r.ariSubmissionId ?? null, ariPhase: r.ariPhase ?? null,
        ariDecision: r.ariDecision ?? null, ariLastSyncAt: iso(r.ariLastSyncAt),
        ariSendError: r.ariSendError ?? null,
        hackatimeUid: r.hackatimeSourceUid ?? null,
        hackatimeProjects: joinList(r.hackatimeSourceProjects),
        hackatimeHours: r.hackatimeHours, creditsAwarded: r.creditsAwarded,
        unifiedRecordId: r.unifiedAirtableRecordId ?? null, unifiedSentAt: iso(r.unifiedSentAt),
        votes: r._count.votes, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      }));
    },
  },
  {
    table: "Credit Transactions",
    pruneStale: false,
    fields: [
      id,
      { name: "user", type: "string" },
      { name: "amount", type: "number" },
      { name: "type", type: "string" },
      { name: "description", type: "string" },
      { name: "submissionId", type: "string" },
      { name: "shopOrderId", type: "string" },
      { name: "createdAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.creditTransaction.findMany({
        select: {
          id: true, amount: true, type: true, description: true, submissionId: true, shopOrderId: true, createdAt: true,
          user: { select: { name: true, email: true } },
        },
        take: 2000, orderBy: { createdAt: "desc" },
      });
      return rows.map((r) => ({
        id: r.id, user: r.user?.name ?? r.user?.email ?? null, amount: r.amount, type: r.type,
        description: r.description ?? null, submissionId: r.submissionId ?? null, shopOrderId: r.shopOrderId ?? null,
        createdAt: iso(r.createdAt),
      }));
    },
  },
  {
    table: "Order Events",
    pruneStale: false,
    fields: [
      id,
      { name: "order", type: "string" },
      { name: "eventType", type: "string" },
      { name: "status", type: "string" },
      { name: "previousState", type: "string" },
      { name: "newState", type: "string" },
      { name: "actor", type: "string" },
      { name: "actorType", type: "string" },
      { name: "description", type: "string" },
      { name: "createdAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.orderEvent.findMany({
        select: { id: true, orderId: true, eventType: true, status: true, previousState: true, newState: true, actor: true, actorType: true, description: true, createdAt: true },
        take: 2000, orderBy: { createdAt: "desc" },
      });
      return rows.map((r) => ({
        id: r.id, order: r.orderId, eventType: r.eventType, status: r.status,
        previousState: r.previousState, newState: r.newState, actor: r.actor, actorType: r.actorType,
        description: r.description ?? null, createdAt: iso(r.createdAt),
      }));
    },
  },
  {
    table: "Shipments",
    fields: [
      id,
      { name: "order", type: "string" },
      { name: "carrier", type: "string" },
      { name: "trackingNumber", type: "string" },
      { name: "status", type: "string" },
      { name: "recipientEmail", type: "string" },
      { name: "note", type: "string" },
      { name: "shippedAt", type: "datetime" },
      { name: "deliveredAt", type: "datetime" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.shipment.findMany({
        select: { id: true, orderId: true, carrier: true, trackingNumber: true, status: true, recipientEmail: true, note: true, shippedAt: true, deliveredAt: true, createdAt: true, updatedAt: true },
      });
      return rows.map((r) => ({
        id: r.id, order: r.orderId, carrier: r.carrier ?? null, trackingNumber: r.trackingNumber ?? null,
        status: r.status ?? null, recipientEmail: r.recipientEmail ?? null, note: r.note ?? null,
        shippedAt: iso(r.shippedAt), deliveredAt: iso(r.deliveredAt),
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      }));
    },
  },
  {
    table: "Email Deliveries",
    pruneStale: false,
    fields: [
      id,
      { name: "order", type: "string" },
      { name: "recipientEmail", type: "string" },
      { name: "eventType", type: "string" },
      { name: "status", type: "string" },
      { name: "attempts", type: "number" },
      { name: "errorMessage", type: "string" },
      { name: "lastAttemptAt", type: "datetime" },
      { name: "sentAt", type: "datetime" },
      { name: "createdAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.emailDelivery.findMany({
        select: { id: true, orderId: true, recipientEmail: true, eventType: true, status: true, attempts: true, errorMessage: true, lastAttemptAt: true, sentAt: true, createdAt: true },
        take: 2000, orderBy: { createdAt: "desc" },
      });
      return rows.map((r) => ({
        id: r.id, order: r.orderId ?? null, recipientEmail: r.recipientEmail, eventType: r.eventType, status: r.status,
        attempts: r.attempts, errorMessage: r.errorMessage ?? null,
        lastAttemptAt: iso(r.lastAttemptAt), sentAt: iso(r.sentAt), createdAt: iso(r.createdAt),
      }));
    },
  },
  {
    table: "Projects",
    fields: [
      id,
      { name: "user", type: "string" },
      { name: "title", type: "string" },
      { name: "description", type: "string" },
      { name: "githubUrl", type: "string" },
      { name: "demoUrl", type: "string" },
      { name: "hackatimeProjects", type: "string" },
      { name: "aiDeclaration", type: "string" },
      { name: "thumbnailUrl", type: "string" },
      { name: "flagged", type: "boolean" },
      { name: "flaggedReason", type: "string" },
      { name: "doubleDipYsws", type: "string" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.project.findMany({
        select: { id: true, title: true, description: true, githubUrl: true, demoUrl: true, hackatimeProjects: true, aiDeclaration: true, thumbnailUrl: true, flaggedAt: true, flaggedReason: true, doubleDipYsws: true, createdAt: true, updatedAt: true, user: { select: { name: true, email: true } } },
      });
      return rows.map((r) => ({
        id: r.id, user: r.user?.name ?? r.user?.email ?? null, title: r.title,
        description: r.description ?? null, githubUrl: r.githubUrl ?? null, demoUrl: r.demoUrl ?? null,
        hackatimeProjects: joinList(r.hackatimeProjects), aiDeclaration: r.aiDeclaration ?? null,
        thumbnailUrl: r.thumbnailUrl ?? null,
        flagged: r.flaggedAt !== null,
        flaggedReason: r.flaggedReason ?? null,
        doubleDipYsws: r.doubleDipYsws ?? null,
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      }));
    },
  },
  {
    table: "Journal Entries",
    pruneStale: false,
    fields: [
      id,
      { name: "user", type: "string" },
      { name: "title", type: "string" },
      { name: "entryDate", type: "datetime" },
      { name: "projectId", type: "string" },
      { name: "capturedSeconds", type: "number" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.journalEntry.findMany({
        select: { id: true, title: true, entryDate: true, projectId: true, capturedSeconds: true, createdAt: true, updatedAt: true, user: { select: { name: true, email: true } } },
        take: 2000, orderBy: { createdAt: "desc" },
      });
      return rows.map((r) => ({
        id: r.id, user: r.user?.name ?? r.user?.email ?? null, title: r.title,
        entryDate: iso(r.entryDate), projectId: r.projectId ?? null, capturedSeconds: r.capturedSeconds,
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      }));
    },
  },
  {
    table: "Recipients",
    fields: [
      id,
      { name: "order", type: "string" },
      { name: "email", type: "string" },
      { name: "name", type: "string" },
      { name: "city", type: "string" },
      { name: "country", type: "string" },
      { name: "createdAt", type: "datetime" },
      { name: "updatedAt", type: "datetime" },
    ],
    rows: async () => {
      const rows = await prisma.passportRecipient.findMany({
        select: { id: true, orderId: true, email: true, name: true, city: true, country: true, createdAt: true, updatedAt: true },
      });
      return rows.map((r) => ({
        id: r.id, order: r.orderId, email: r.email, name: r.name ?? null,
        city: r.city ?? null, country: r.country ?? null,
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      }));
    },
  },
  {
    table: "Org Members",
    fields: [
      id,
      { name: "org", type: "string" },
      { name: "user", type: "string" },
      { name: "role", type: "string" },
    ],
    rows: async () => {
      const rows = await prisma.orgMember.findMany({
        select: { id: true, role: true, org: { select: { name: true } }, user: { select: { name: true, email: true } } },
      });
      return rows.map((r) => ({
        id: r.id, org: r.org?.name ?? null, user: r.user?.name ?? r.user?.email ?? null, role: r.role,
      }));
    },
  },
];

export interface TableSyncResult {
  table: string;
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  /**
   * Cells blanked because this run withholds the column (`cfg.withheld`).
   *
   * Reported separately from `updated` because it is the only number that tells
   * an operator whether turning `AIRTABLE_MIRROR_PII` off actually did anything.
   * Zero here with a non-zero `unchanged` means the base was already clean.
   *
   * It counts cells this sync could *see* being blanked. It is not a count of
   * exposure removed: a value already read out of Airtable, exported, or synced
   * elsewhere is gone from our hands and stays gone.
   */
  clearedPiiCells?: number;
  /**
   * Set when the base rejected the read of the withheld columns, so this run
   * cannot tell whether they hold anything. Reported rather than assumed empty:
   * "the columns are not readable" and "the columns are clean" are different
   * answers and only one of them is safe to act on.
   */
  piiClearUnavailable?: boolean;
  error?: string;
}

function sameValue(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v === undefined || v === null ? null : v);
  return norm(a) === norm(b);
}

export async function syncMirrorTable(cfg: MirrorTableConfig): Promise<TableSyncResult> {
  const result: TableSyncResult = { table: cfg.table, created: 0, updated: 0, deleted: 0, unchanged: 0 };
  try {
    await ensureTable(cfg.table, cfg.fields);
    const fieldNames = cfg.fields.map((f) => f.name);
    // Ask for the withheld columns too. Airtable 422s on an unknown `fields[]`
    // entry, and a column missing from the table is exactly the case where
    // there is nothing to clear — so tolerate a 422 that names only withheld
    // columns and fall back to reading just the mirrored ones. Anything else is
    // a real read failure and still propagates.
    const withheld = (cfg.withheld ?? []).filter((c) => !fieldNames.includes(c));
    const readFields = [...fieldNames, ...withheld];
    let existing: AirtableRecord[];
    let readable = withheld;
    try {
      existing = await listRecords(cfg.table, readFields);
    } catch (e) {
      const namesUnknownColumns =
        e instanceof AirtableError &&
        e.status === 422 &&
        withheld.some((c) => e.message.toLowerCase().includes(c.toLowerCase()));
      if (!namesUnknownColumns) throw e;
      existing = await listRecords(cfg.table, fieldNames);
      readable = [];
      if (withheld.length > 0) result.piiClearUnavailable = true;
    }

    const dbRows = await cfg.rows();
    const byId = new Map(dbRows.map((r) => [String(r.id), r]));
    let cleared = 0;

    const toCreate: Array<{ fields: Record<string, unknown> }> = [];
    const toUpdate: Array<{ id: string; fields: Record<string, unknown> }> = [];
    const seen = new Set<string>();

    for (const record of existing) {
      const key = record.fields.id;
      if (typeof key === "string" && byId.has(key)) {
        seen.add(key);
        const wanted = byId.get(key)!;
        const changed = fieldNames.some((f) => !sameValue(wanted[f], record.fields[f]));
        // A withheld column is absent from `wanted`, so `changed` cannot see it:
        // a record whose only delta was "this column should not be here"
        // counts as unchanged and is never PATCHed, which is exactly how the
        // value outlived the flag being turned off. Detect that here and send an
        // explicit null, which is how Airtable clears a cell.
        // "" is as empty as null for this purpose: a blank cell holds nothing,
        // and nulling it would be a write that changes nothing.
        const blank = readable.filter(
          (f) => record.fields[f] !== undefined && record.fields[f] !== null && record.fields[f] !== "",
        );
        cleared += blank.length;
        if (changed || blank.length > 0) {
          toUpdate.push({
            id: record.id,
            // A PATCH is a partial update, so `wanted` keeps the mirrored
            // columns current and the explicit nulls blank the withheld ones.
            fields: { ...wanted, ...Object.fromEntries(blank.map((f) => [f, null])) },
          });
        } else {
          result.unchanged += 1;
        }
      }
    }
    // A row with a blank/non-string id fails the match above, so it is neither
    // counted stale nor seen: every DB row looks unseen and each run appends a
    // full duplicate set. Stop instead of growing.
    const keyless = existing.filter((r) => typeof r.fields.id !== "string").length;
    if (keyless > 0) {
      result.error = `${keyless} row(s) in "${cfg.table}" have no usable id value — refusing to create, which would duplicate every row. Fix or delete them in Airtable first.`;
      return result;
    }

    for (const row of dbRows) if (!seen.has(String(row.id))) toCreate.push({ fields: row });

    result.created = await createRecords(cfg.table, toCreate);
    result.updated = await updateRecords(cfg.table, toUpdate);
    // Only once the PATCH has actually been accepted: this is a claim about a
    // write, and a throw above leaves it at zero.
    if (cleared > 0) result.clearedPiiCells = cleared;

    // Never prune against an empty source read or a capped window that misses
    // part of the table's history.
    const stale =
      dbRows.length > 0 && cfg.pruneStale !== false
        ? existing
            .filter((r) => {
              const key = r.fields.id;
              return typeof key === "string" && !byId.has(key);
            })
            .map((r) => r.id)
        : [];
    result.deleted = await deleteRecords(cfg.table, stale);
  } catch (e) {
    result.error = e instanceof AirtableError || e instanceof Error ? e.message : String(e);
  }
  return result;
}

/**
 * The mirror's field/row shape for the current value of `AIRTABLE_MIRROR_PII`.
 *
 * What turning the flag off does and does not accomplish, since the difference
 * is the whole point of the flag and it used to go unstated:
 *
 * - It stops *adding* PII. Always.
 * - It now also blanks the cells it can see, via `withheld` — but only in
 *   tables this run reads. `lib/services/retention.ts` bounds nothing here: it
 *   only ever touches Postgres. The four `pruneStale: false` tables
 *   (`Credit Transactions`, `Order Events`, `Email Deliveries`,
 *   `Journal Entries`) are capped at 2000 rows and never pruned, so retention
 *   deleting an `EmailDelivery` from Postgres leaves its recipient email and
 *   raw provider error sitting in the base indefinitely. Their withheld columns
 *   are still cleared — on the rows inside the read window.
 * - It cannot recall anything. A value already read out of Airtable, exported,
 *   screenshotted or synced into another tool is outside our control, and
 *   Airtable keeps its own cell revision history. This reduces a base; it does
 *   not un-disclose.
 */
export function enabledMirrorTables(): MirrorTableConfig[] {
  if (mirrorPiiEnabled()) return MIRROR_TABLES;
  return MIRROR_TABLES.map((cfg) => {
    const drop = PII_COLUMNS[cfg.table];
    if (!drop || drop.length === 0) return cfg;
    const dropSet = new Set(drop);
    return {
      // Spread cfg: rebuilding it field-by-field dropped `pruneStale`, and since
      // the prune test is `pruneStale !== false`, undefined read as "prune" and
      // would delete everything past the 2000-row `take` window on the capped
      // append-only tables.
      ...cfg,
      table: cfg.table,
      fields: cfg.fields.filter((f) => !dropSet.has(f.name)),
      // Only columns the mirror actually declares: a name in PII_COLUMNS that no
      // field lists is already absent, so there is nothing to clear.
      withheld: cfg.fields.filter((f) => dropSet.has(f.name)).map((f) => f.name),
      rows: async () => {
        const rows = await cfg.rows();
        return rows.map((r) => {
          const c = { ...r };
          for (const key of dropSet) delete c[key];
          return c;
        });
      },
    };
  });
}

export async function syncAllToAirtable(): Promise<TableSyncResult[]> {
  if (!isAirtableConfigured()) return [];
  const results: TableSyncResult[] = [];
  for (const cfg of enabledMirrorTables()) {
    results.push(await syncMirrorTable(cfg));
  }
  return results;
}
