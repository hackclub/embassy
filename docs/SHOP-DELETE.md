# Deleting a shop item

Written 2026-10-06. Source carries no comments (`CODE_STYLE.md`), so the reasoning
for `deleteShopItemAction` and the delete button lives here.

## The bug this replaces

`prisma/schema.prisma:642` declares the relation from `ShopOrder` to `ShopItem` as
`onDelete: Restrict`. Postgres enforces it, so a `ShopItem` with any `ShopOrder`
row pointing at it cannot be deleted. The error is:

```
Foreign key constraint violated on the constraint: `ShopOrder_itemId_fkey`
```

That is not a theory. It was reproduced against the dev database inside a
transaction that was rolled back: create a throwaway item, insert one order
against it, try the delete, and the count went from 0 to 1 orders and the delete
threw with Prisma code `P2003`.

The old action returned `Promise<void>` and wrapped the delete in
`try { ... } catch { return; }`. So a superadmin who clicked Delete on a prize
that had ever been ordered got a pending button flicker, the card still there,
and not one word of explanation. They would click again. The auditLog call sat
after the try/catch, so the attempt left no trace either. Hide, which is the
action that actually works and is the intended substitute, was one button to the
left and never mentioned.

Silently swallowing a database error is worse than crashing. A crash gets a stack
trace and a report. Silence gets a superadmin believing the delete worked.

## What the action does now

```ts
export async function deleteShopItemAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState>
```

`ShopAdminFormState` is the `{ error?, ok? } | undefined` type already used by
`upsertShopItemAction` in the same file. Nothing new to learn, one shape for the
whole admin shop screen.

The order of operations:

1. `requireSuperadmin()`. Still SUPERADMIN only, unchanged.
2. Read `itemId`, look up the item name. A missing id or a vanished item is an
   error the admin sees, not a no-op.
3. `prisma.shopOrder.count({ where: { itemId } })`. Above zero, refuse. No delete
   is attempted, so no exception is raised and nothing is left half done.
4. Delete inside a try. Anything thrown is either a foreign key violation or a
   genuine unexpected failure, and the two are told apart.
5. On success, the existing `SHOP_ITEM_DELETED` audit row is unchanged, then
   `revalidatePath` for `/admin/shop` and `/me/shop`, then `{ ok: ... }`.

The refusal message names the item and the count, and says what to do:

```
"Sticker Pack" has 4 orders, so it can't be deleted. Hide it instead, or cancel
the orders first.
```

Singular is singular. "1 orders" would be the kind of small wrongness that makes
a message feel machine written.

### Telling the two failures apart

`isForeignKeyViolation` checks the error `code` for `P2003` (the Prisma client)
or `23503` (raw Postgres). Both are handled, on the precedent of
`isUniqueViolation` in `app/actions/me.ts:255`, which checks the same pair of
codes for unique violations.

Why bother, when the pre-count should have caught it: someone can buy the prize
between the count and the delete. Two requests land close together, the first
sees zero orders, the second inserts an order, the first delete throws. If that
path returned a generic failure the admin would be told to try again, and
retrying would fail identically forever, which is the original bug wearing a
different hat. So on `P2003` the action re-counts, which is now at least one, and
refuses with the same specific message. The admin is never left guessing.

Anything else that throws is a real fault. It goes to `logger.error` with the
message and the item id, matching how `app/actions/admin.ts:383` handles a
failed credit adjustment, and returns `"Couldn't delete the item. Try again."`.
Logged, not silent.

### Refusals are audited too

A refused delete writes `SHOP_ITEM_DELETE_REFUSED` with the count in
`afterValue`. This is a judgement call and worth stating.

The argument for: the button is destructive and superadmin only. Someone tried to
destroy a record and the system stopped them. That is exactly the shape of event
an audit trail exists to answer questions about, and "how often does this happen"
turns into "is something wrong with this item, this admin, or the shop flow".
The old code logged nothing at all on failure, which is the gap being closed.

The argument against: the audit table is meant to record what happened to data,
and here nothing happened to data. Filler rows make the real entries harder to
find.

The against case wins on volume assumptions and loses on severity. Nobody is
clicking delete at random, so the row rate is low, and a refused attempt is more
interesting than a routine edit. It is recorded. If it ever gets noisy the fix is
to filter the action in the activity view, not to stop recording it.

`auditLog` rather than `auditLogSafe`, matching the success path. A failure to
write the audit row surfaces as an error from the action rather than passing
quietly, which is the right way round for a destructive action.

## The UI

`app/(admin)/admin/shop/ShopAdminClient.tsx` no longer has a bare
`<form action={deleteShopItemAction}>` in the card header. Delete is now a
`type="button"` that opens `ConfirmDialog` from
`components/console/confirm-action.tsx`, with:

- `typeToConfirm={item.name}`, so the confirm button stays disabled until the
  exact name is typed. `ConfirmDialog` holds its own `typed` state and does this
  comparison itself.
- `destructive`, so the confirm button renders in the destructive variant.
- `pending={deleting}` and `pendingLabel="Deleting…"`, from the action's own
  `useActionState` pending flag.
- `onConfirm={() => deleteFormRef.current?.requestSubmit()}`, submitting a hidden
  form that carries the `useActionState` action. `ConfirmDialog` calls a plain
  callback, it does not own a form, so the form stays in the page and the dialog
  stays decoupled from it.

The open and close pattern is copied from `BatchCard` in
`app/(admin)/admin/batches/BatchesClient.tsx:190`:

```ts
const deleteOpen = deleteReview !== null && deleteReview.stateBefore !== deleteState;
```

`deleteReview` stores the action state as it was when the dialog opened. When the
action returns a new state the identity comparison goes false and the dialog
closes. No `useEffect`, and a stale failure from a previous attempt cannot wedge
the dialog shut.

The error and success messages render through the existing `FormAlerts`, below
the edit form, in the same style as the save messages. Its error branch has
`role="alert"` on the `Alert`, so the refusal is announced rather than only
being seen.

Permission model unchanged. `requireSuperadmin()` still guards the action, and
the button is still only rendered when `canDelete` is true. Note that the button
being hidden is not the security boundary, the server-side check is. Both were
already there and both stay.

## What I could not check

- No shop-specific test exists. `glob **/*shop*` finds only the action and the
  service, so there was no targeted path to run. The check above was a throwaway
  script against the dev database inside a rolled back transaction, since a test
  would be a fourth file and I only own three.
- The dialog has not been exercised in a browser. The wiring follows
  `BatchesClient`, and that pattern works, but I did not click through it. A
  dev server is already running on port 3000 and starting a second one causes an
  Auth.js redirect loop, so I did not start one.
- `bunx tsc --noEmit` and `bun run lint` are clean for these files. The 12 lint
  warnings in the repo are all pre-existing and in files I do not own.