# Admin shop catalogue UX

Written 2026-10-06. Covers `app/(admin)/admin/shop/ShopAdminClient.tsx`,
`app/(admin)/admin/shop/page.tsx` and the three actions in
`app/actions/shop.ts`. Source carries no comments (`CODE_STYLE.md`), so the
reasoning lives here.

Delete has its own document, `docs/SHOP-DELETE.md`. Nothing here changes that
behaviour.

## Toggling visibility

`toggleShopItemActiveAction` used to read `isActive`, then write `!isActive`
with an unguarded `update`. Two admins hitting Hide on the same item at the
same moment both read `true`, both write `false`, and a Hide then Show round
trip lands on Hidden. The admin sees the button flip back and cannot work out
why.

The fix is the conditional write the rest of this repo already uses for money
and for stock: `docs/LIB-SUBDIRS.md` on `spendCredits`, `docs/PAGES.md` on
`buyItemInTx` step 9 and on `refundOrder`.

```ts
const nextIsActive = !item.isActive;
const won = await prisma.shopItem.updateMany({
  where: { id: itemId, isActive: item.isActive },
  data: { isActive: nextIsActive },
});
if (won.count === 0) {
  return {
    error: `"${item.name}" was changed by someone else while you were looking. Check whether it should be visible before trying again.`,
  };
}
```

The guard is the value that was observed. If someone else moved the item in
between the read and the write, the predicate no longer matches, `count` is
zero, and nothing is written. The admin is told the item moved rather than left
looking at a stale badge.

The alternative, taking the intended next state as a hidden form field, was
rejected. It removes the read but it does not remove the race: two requests
carrying `next=false` still both write `false`, and the second one silently
undoes the first admin's intent. Passing the intended state also means the
button and the hidden field can disagree, because the button label comes from
the server-rendered row and the field from a render that may be a revalidation
behind. One source of truth, guarded, is easier to reason about.

The signature changed to `(prev, formData)` returning `ShopAdminFormState`,
which is what every other action in the file already uses. That buys three
things:

- The button gets a pending state. It reads "Hiding…" or "Showing…" and is
  `disabled`, so a double click cannot fire a second request in the first
  place. The old `useFormStatus` alternative would have needed a separate
  submit-button component per card, and the label logic is already per card.
- Success and failure have somewhere to go. The success string names the item
  and says where it now is, so a Hide that lands is confirmed rather than
  inferred from a pill that may not have re-rendered yet.
- `useConfirmGate` and the save and delete feedback all read the same shape.

## Description is prose, so it gets a textarea

The schema allowed 300 characters and `/me/shop` renders the description as a
wrapping paragraph. It was edited through a one-line `<input>`, which is the
wrong control for a sentence. It is now `Textarea` from
`components/ui/textarea`, `rows={3}`, `maxLength={300}`, matching the schema
bound so the browser refuses the 301st character instead of the server.

`maxLength` is on the `Name` input too (80) and `Category` (40), for the same
reason. Those bounds were already in Zod and previously invisible.

The character counter is a `<p>` wired up with `aria-describedby`, alongside a
hint saying the description is optional and is read by makers on the shop page.
The counter is not a live region on purpose. A live region that changes on every
keystroke is noise in a screen reader, and the number is not urgent; it is read
when focus lands on the field.

`Textarea` carries `field-sizing-content`, so the box grows with the text
instead of scrolling internally. `rows` is the floor.

## Validation: browser for cheap, server for everything

Both forms previously carried `noValidate`, which made `required` on Name,
`min="0"` on Price and `maxLength` decorative. `noValidate` is gone from both.
The browser now blocks an empty name, a negative price and a 301-character
description before a request goes anywhere, and it does it at the field, with a
message in the admin's own language.

`noValidate` is not a free win, so two things back it up:

- The action is still the authority. Zod messages are what the maker reads when
  the browser lets something through, which is anything the browser cannot
  express: name length of 2 to 80, whole-number price, the `-1` sentinels, the
  URL shape of the image field.
- `describeIssues` no longer collapses the Zod issue list to `issues[0]`. It
  dedupes, keeps each message's own punctuation, and joins them into one
  sentence. A form with three bad fields now reports three things.

Every Zod field also got a type-error message, because `z.coerce.number()` on
the string `"abc"` produces "Invalid input: expected number, received NaN",
which tells a maker admin nothing. Price now says "Enter a price", stock says
"Enter a stock count", max per user says "Enter a limit for each maker", and
name says "Enter a name". The image URL message says "Enter a valid image URL"
rather than "Enter a valid URL", so it is clear which field it means.

Empty price needed a schema change, not just a message. `z.coerce.number()` on
`""` yields `0`, so a form submitted with an empty price used to save a
zero-credit item silently. `price` now preprocesses empty and null to
`undefined` so coercion cannot rescue it, and the error is "Enter a price".
`stock` and `maxPerUser` already preprocessed, and both keep their sentinels.

### Where the message sits

`FormAlerts` renders above the Save button, which on a three-column grid with
an image uploader is a long way below the field that is wrong. The feedback now
sits at the top of the form, above the fields, where an error is visible without
scrolling. Success is a plain green `role="status"` paragraph for the same
reason and the announcement reason below.

## Success is announced, and it goes away

`FormAlerts` gives its error branch `role="alert"` and its success branch
nothing, so a screen reader user got no confirmation that a save landed. That
component is not ours to edit. The success branch is rendered in
`ShopAdminClient.tsx` instead, as a `<p role="status">`, the same shape
`BatchesClient.tsx:240-242` uses. The error branch still goes through
`FormAlerts` and keeps its `role="alert"`.

Banners also never went away, so a banner three screens up looked identical to
one that had just fired. `Feedback` retires each success string after eight
seconds. It holds the settled state object it has already shown and compares by
identity, which means a new action result (a new object) always shows again
even when the text is identical, so saving the same item twice announces twice.
Errors do not expire. An error is something to act on, and quietly removing it
would be worse than leaving it.

`role="status"` is a polite live region, so the empty container is always in the
DOM and the text is what changes. That is why the region renders unconditionally
while the paragraph inside it is conditional.

## The create form resets

`NewItemForm` uses uncontrolled inputs with `defaultValue`. On a successful
create the action revalidated, a new card appeared above, and every field still
held what had just been submitted. An admin adding four variants cleared eight
fields by hand each time.

The fix is a `key` on the `<form>` that bumps when the action returns `ok`.
Remounting the form remounts `ItemFields` with it, which resets the uncontrolled
inputs to their empty defaults and, importantly, remounts `ConsoleImageUpload`.
That component holds its URL in `useState`, and a DOM `form.reset()` would not
have touched it, so a stale image would have survived into the next item.

The bump happens during render against a `settled` copy of the action state,
not in an effect. `react-hooks/set-state-in-effect` is an error in this repo's
lint config, and the compare-and-adjust-during-render pattern is the version of
it React recommends for deriving state from a prop.

The edit forms do not reset. An admin who has typed a price and hit Save wants
to see the price they typed, and the row they just saved is still on the page.

## Headings

`CardTitle` renders a `<div>`, so every item name was a `<div>` and heading
navigation skipped the entire catalogue. The page has an `<h1>` from
`PageHeader` and one `<h2>` for "Items", so each item name is now an `<h3>`
inside its `CardTitle`, and "Add an item" is an `<h3>` too. No level is
skipped.

Tailwind preflight resets heading font-size and weight to inherit, so the `<h3>`
picks up `CardTitle`'s `font-heading text-base font-medium` and nothing about
the card's appearance changes.

## The `-1` sentinel is visible text now

`-1 = unlimited` was a placeholder on Stock and Max per user. A placeholder is
not a label (WCAG 3.3.2) and it disappears on the first keystroke, which is
exactly when an admin is checking what they typed. Both fields now carry a
persistent `<p>` reading "Leave empty or use -1 for unlimited.", referenced by
`aria-describedby` so it is announced with the field and stays on screen.

The per-user cap is also in the card header summary, so an admin can see it
without expanding the card and reading a bare number:

```
200 credits · swag · 40 in stock · 2 per user
200 credits · tech · unlimited stock · no per-user limit
```

The wording is "no per-user limit" rather than "unlimited" because the summary
line already uses "unlimited" for stock, and two different meanings of one word
on one line is a small trap.

## Field order

The grid is three columns at `lg`. The image uploader is the tallest single
control and it sat between the numeric fields and the description, which matches
no task an admin performs. The order is now:

1. Name, Price, Category. What you type every time.
2. Description, full width. Prose, so it gets the whole row.
3. Stock, Max per user, Active. The limits and the visibility switch.
4. Image, full width. The occasional task, and the tallest thing on the page,
   so it goes last.

The Active checkbox carries `self-end` so it sits on the baseline of the row
rather than floating at the top of a cell it does not fill.

## Kept deliberately

- **The raw `<input type="checkbox">` for isActive.** base-ui's `Checkbox`
  renders a `<button>`, which does not submit `isActive=on`, and the action
  reads that exact value. `docs/FLOWS.md` records the same reasoning for
  `BuyItemForm`'s native select. Native is correct here.
- **StatusPill tone.** Hidden is neutral, not danger. Hidden is a state an admin
  chose, and the old red badge cried wolf on every deliberately unpublished
  item. Contrast passes on both tones.
- **`pendingOrders` in the PageHeader button label.** The button ground is
  near-black, so an alpha-white pill over it reads as a grey smudge, and a
  screen reader announces the name anyway. The parenthesised number keeps the
  visible text and the announced text in step.
- **`ConfirmDialog` and `useConfirmGate`.** Unchanged. Worth knowing that
  `useConfirmGate` closes the dialog when the action state changes identity,
  which is what fixes the old bug where the first click did not open it.
- **The Card layout.** A table with a sheet would be a bigger change than the
  owner asked for.

## What I could not verify

- **Nothing was clicked in a browser.** No dev server was started, since one is
  already on port 3000 and a second causes an Auth.js redirect loop. The
  pending labels, the form reset, the eight second expiry and the live region
  are reasoned from the React and DOM behaviour, not observed.
- **No action was invoked.** Nothing was submitted to a real server action, so
  `describeIssues`, the guarded `updateMany` and the `ok` strings have not run
  against the dev database. The Zod schema and `describeIssues` were exercised
  on their own through throwaway scripts, which is where the message strings in
  this document came from.
- **The reset is the least certain thing here.** The `key` bump is a standard
  remount and `ConsoleImageUpload` seeds its state from `defaultValue`, so a
  remount clears it, but a real create-then-type-then-create round trip has not
  been run. If a field survives a reset, the cause will be state held above the
  remount boundary.
- **The toggle race has not been reproduced.** `count === 0` on the guarded
  `updateMany` is the documented Prisma behaviour for a predicate that matched
  nothing, and the same guard is load-bearing in
  `lib/services/credits.service.ts`, but the two-admins-one-moment scenario was
  not staged against the dev database. No shop item or order was created,
  modified or deleted; the database still has the single "Passport" item with
  zero orders.
- **No test file was added for any of this.** There is no DOM harness
  installed (no jsdom, no happy-dom, no testing-library), so interaction cannot
  be tested here at all, and a test would be a fourth file nobody here owns.
- **What a throwaway static render did confirm**, using
  `renderToStaticMarkup` with one active item and one hidden one:
  headings render `h1 h2 h3 h3 h3` with nothing skipped, `aria-describedby`
  points at both hint ids, the counter reads "20 of 300 characters", the
  sentinel paragraph is present twice, no `novalidate` survives, `maxLength` is
  on the name input and the textarea, the description cell comes before the
  stock cell, the image uploader is last, the header summary shows
  "no per-user limit" and "1 per user", and the toggle labels are "Hide" and
  "Show". That render was a scratch script, run and deleted, not a committed
  test. It cannot see a pending state, a timer or a reset.
- **Screen reader behaviour is reasoned, not tested.** `role="status"` on a
  container that is present before the text lands is the correct pattern and
  matches `BatchesClient`, but it has not been checked in NVDA or VoiceOver.
- **`bunx tsc --noEmit` and `bun run lint` are clean for these files.** The 10
  lint warnings in the repo are pre-existing and in files nobody here owns.
