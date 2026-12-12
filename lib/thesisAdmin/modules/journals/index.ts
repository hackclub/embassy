import { prisma } from "@/lib/prisma";
import {
  isJournalReviewEnabled,
  journalReviewScope,
  journalReviewTabWhere,
} from "@/lib/journalReview";
import { decideJournalReview } from "@/lib/services/journalReview.service";
import { conflict, invalid, notFound } from "../../errors";
import { defineModule, defineRoute, type AdminContext } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { ok } from "../../types";
import { fields, optional, type Field } from "../../validation";
import { journalDetail, journalSelect, serializeJournals } from "./serialize";

// hours arrive as numbers on the wire; the service parses decimal strings
const hoursField = (): Field<string> => ({
  optional: false,
  parse(value, name) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw invalid(`${name} must be a number.`, name);
    }
    return String(value);
  },
});

const teammateHoursField = (): Field<Record<string, string>> => ({
  optional: false,
  parse(value, name) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw invalid(`${name} must be an object.`, name);
    }
    const hours = hoursField();
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        hours.parse(entry, name),
      ]),
    );
  },
});

interface DecisionBody {
  decision: "approve" | "changes" | "reject";
  approvedHours?: string;
  hoursReasoning?: string;
  technicalFeatures?: string;
  deflationReason?: string;
  noteToMaker?: string;
  teammateHours?: Record<string, string>;
  validZine?: boolean;
}

const text = () => optional(fields.string({ max: 5000 }));

async function loadJournal(submissionId: string) {
  const row = await prisma.submission.findFirst({
    where: { id: submissionId, ...journalReviewScope },
    select: journalSelect,
  });
  if (!row) throw notFound("That submission is not in the journal queue.");
  return row;
}

async function decide(context: AdminContext<object, DecisionBody>) {
  const { body, claims } = context;
  const submissionId = context.params.id as string;
  await loadJournal(submissionId);
  const actor = await context.actor();
  if (!actor.userId) {
    throw conflict("Deciding a journal needs an Embassy account.");
  }
  const result = await decideJournalReview(actor.userId, submissionId, {
    kind: body.decision,
    approvedHours: body.approvedHours,
    hoursReasoning: body.hoursReasoning,
    technicalFeatures: body.technicalFeatures,
    deflationReason: body.deflationReason,
    noteToMaker: body.noteToMaker,
    teammateHours: body.teammateHours,
    validZine: body.validZine,
  });
  const row = await loadJournal(submissionId);
  const [submission] = await serializeJournals([row], claims.pii);
  if (!result.ok) {
    // an approval that settled but failed the unified handoff is not a conflict
    if (row.status === "ACCEPTED") {
      return ok({ submission, unified_error: result.error });
    }
    throw conflict(result.error);
  }
  return ok({ submission, unified_error: null });
}

export const journalsModule = defineModule({
  key: "journals",
  actions: ["list", "get", "decide"],
  enabled: isJournalReviewEnabled,
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/journals",
      action: "list",
      query: {
        ...pageFields,
        tab: optional(fields.oneOf(["to_review", "decided"] as const)),
      },
      handler: async ({ claims, query }) => {
        const tab = query.tab === "decided" ? "decided" : "toReview";
        const window = pageWindow(query);
        const where = journalReviewTabWhere(tab);
        const total = await prisma.submission.count({ where });
        const rows = await prisma.submission.findMany({
          where,
          select: journalSelect,
          orderBy:
            tab === "decided"
              ? [{ reviewedAt: "desc" }, { id: "asc" }]
              : [{ createdAt: "asc" }, { id: "asc" }],
          skip: window.offset,
          take: window.limit + 1,
        });
        const page = buildPage(rows, window, total);
        return ok({
          ...page,
          data: await serializeJournals(page.data, claims.pii),
        });
      },
    }),
    defineRoute({
      method: "GET",
      pattern: "/journals/:id",
      action: "get",
      handler: async ({ claims, params }) =>
        ok(
          await journalDetail(
            await loadJournal(params.id as string),
            claims.pii,
          ),
        ),
    }),
    defineRoute({
      method: "POST",
      pattern: "/journals/:id/decision",
      action: "decide",
      body: {
        decision: fields.oneOf(["approve", "changes", "reject"] as const),
        approvedHours: optional(hoursField()),
        hoursReasoning: text(),
        technicalFeatures: text(),
        deflationReason: text(),
        noteToMaker: text(),
        teammateHours: optional(teammateHoursField()),
        validZine: optional(fields.boolean()),
      },
      handler: decide,
    }),
  ],
});
