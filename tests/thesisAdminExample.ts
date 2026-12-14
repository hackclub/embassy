import { markNothingWritten } from "@/lib/thesisAdmin/errors";
import { handleThesisRequest } from "@/lib/thesisAdmin/dispatch";
import { defineModule, defineRoute } from "@/lib/thesisAdmin/module";
import {
  buildPage,
  pageFields,
  pageWindow,
} from "@/lib/thesisAdmin/pagination";
import { created, ok } from "@/lib/thesisAdmin/types";
import { fields, optional } from "@/lib/thesisAdmin/validation";
import "./thesisAdminKit";

export const counter = { executions: 0 };

const widgets = defineModule({
  key: "widgets",
  actions: ["list", "create", "ban", "delete"],
  superadminActions: ["delete"],
  statuses: ["new", "old"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/widgets",
      action: "list",
      query: { ...pageFields, q: optional(fields.string({ max: 50 })) },
      handler: async ({ query }) => {
        const window = pageWindow(query);
        return ok(buildPage([{ id: "w1", q: query.q ?? null }], window, 1));
      },
    }),
    defineRoute({
      method: "POST",
      pattern: "/widgets",
      action: "create",
      body: {
        name: fields.string({ min: 3, max: 20 }),
        count: optional(fields.integer({ min: 0, max: 9 })),
      },
      handler: async ({ body }) => {
        counter.executions += 1;
        return created({ widget: { name: body.name, count: body.count ?? 0 } });
      },
    }),
    defineRoute({
      method: "POST",
      pattern: "/widgets/:id/ban",
      action: "ban",
      handler: async ({ params, assertNotSelf, audit }) => {
        await assertNotSelf(params.id as string, "You cannot ban yourself.");
        await audit({
          entityType: "Widget",
          entityId: params.id as string,
          action: "widget.ban",
        });
        return ok({ widget: { id: params.id } });
      },
    }),
    defineRoute({
      method: "DELETE",
      pattern: "/widgets/:id",
      action: "delete",
      handler: async () => ok({ deleted: true }),
    }),
    defineRoute({
      method: "POST",
      pattern: "/widgets/pay",
      action: "create",
      mutatesMoney: true,
      handler: async () => {
        counter.executions += 1;
        return created({ paid: true });
      },
    }),
    defineRoute({
      method: "POST",
      pattern: "/widgets/early",
      action: "create",
      handler: async () => {
        counter.executions += 1;
        throw markNothingWritten(new Error("failed before any write"));
      },
    }),
    defineRoute({
      method: "POST",
      pattern: "/widgets/boom",
      action: "create",
      handler: async () => {
        counter.executions += 1;
        throw new Error("secret detail that must not leak");
      },
    }),
  ],
});

const off = defineModule({
  key: "journals",
  actions: ["list"],
  enabled: () => false,
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/journals",
      action: "list",
      handler: async () => ok({}),
    }),
  ],
});

const undeclared = defineModule({
  key: "extras",
  actions: ["list"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/extras",
      action: "wipe",
      handler: async () => ok({}),
    }),
  ],
});

export const modules = [widgets, off, undeclared];
export const call = (request: Request) => handleThesisRequest(request, modules);
export const base = "/api/thesis/v1";

export async function errorOf(response: Response) {
  const body = (await response.json()) as {
    error: { code: string; message: string; field?: string };
  };
  return { status: response.status, ...body.error };
}
