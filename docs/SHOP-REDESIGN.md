# The shop rework: pictures, and a popup to order from

Written 2026-10-06. Covers `app/(site)/me/shop/page.tsx`,
`app/(site)/me/shop/ShopItemCard.tsx`, `app/(site)/me/shop/BuyItemForm.tsx`
and the `note` field that `buyShopItemAction` in `app/actions/me.ts` now
reads. Source carries no comments (`CODE_STYLE.md`), so the reasoning is here.

The owner's brief: the shop should just have PNGs of the item, greyed out if
the credits are short and coloured when they are enough, and a click should
open a popup with the quantity, the HCA address and the order notes on the
right, the product and its description on the left.

## The grid is a picture and a price

The card used to be a three-column `Card` with the image at the top, the name,
the description, the price, stock badges and a `BuyItemForm` in the footer. The
image was one of six things competing for attention, and it is the only one a
maker shops on.

It is now the card. `aspect-square`, `object-contain`, full bleed, with the name
and the price underneath in two short lines and one line of state beneath that
when there is any. The description is gone from the card and lives in the
popup, which is where the owner put it.

`object-contain` rather than `object-cover` is a change worth naming. A cover
crops to fill, so a maker seeing a sticker pack photo cropped through the
middle cannot tell it is a pack. Containing shows the whole picture the shop
admin uploaded, and the frame is `bg-govuk-grey-1` so a transparent PNG sits on
a flat ground rather than on white.

An item with no image gets "No picture yet" on that same grey ground. The old
card printed the item's name there, which meant a nameless image and a name
twice.

## Dimmed, and never dimmed alone

The affordability treatment is `opacity-55 grayscale` on the image frame and
nothing else. It does not hide the price, it does not remove the card from the
grid, and it does not stop the card being a button.

Three things carry the state, and only one of them is colour:

1. The image is desaturated and dimmed.
2. A visible sentence under the price says what is wrong. "You need 80 more
   credits to afford this.", "Hacker Sticker Pack is sold out right now.", "You
   have bought every Hacker Sticker Pack you can.", "You already have a
   passport on the way."
3. The card's accessible name is the item name, the price and that same
   sentence. `aria-label` on the `DialogTrigger`.

Point 3 is not redundant with point 2. The sentence is inside the button, so a
screen reader reads it as part of the name and the maker hears the shortfall
without opening anything. Without the `aria-label` the name would be the price
and the name only, because the visible text is spans inside a button and
nothing marks the sentence as the state.

A maker who cannot afford something must still be able to read what it is and
what it costs, because credits arrive over weeks. So the price stays, the card
stays, and the card stays clickable. Greying something out is not the same as
removing it, and here the maker's next action is to go away and earn.

`buyBlocker` is one exported function so the card and the popup cannot disagree
about whether an item is buyable. It runs in both places and returns the same
string.

## Dialog, not sheet

Both exist in `components/ui`. The popup is a `Dialog`.

A sheet is an edge panel for a narrow column of controls that belongs to a
surface you are working in. This is a centred decision about one object, with
two columns side by side, and it has one job: pick a quantity and confirm. A
sheet would push the product off to the side and force a scroll to see what is
being bought.

`DialogContent` also brings the modal contract with it. base-ui's `Popup` traps
focus, closes on Escape, moves focus in on open and returns it to the trigger
on close, and marks the rest of the document inert. Hand-rolling that is the
thing `docs/DESIGN.md` and `CODE_STYLE.md` both warn about.

The trigger is the whole card. It renders as a `<button>` with
`aria-haspopup="dialog"`, and it is one big target rather than a small "buy"
button, which is what makes the popup discoverable at all now that the card
has no other affordance on it.

## Why the address is read only

The popup shows the maker's HCA address. It does not let them edit it, and
that is a decision rather than an omission.

The only writer of `User.addressLine1` and its five siblings is `auth.ts`, on
sign in, from the Hack Club Accounts profile (`auth.ts:343-367` in
`post_signin_profile_refresh`). There is no maker-facing settings page anywhere
in `app/(site)`: I checked, the only routes are `/`, `/me`, `/me/shop`,
`/me/journal`, `/me/leaderboard`, `/submit`, `/vote`, `/welcome`, `/logout`
and `/recipient/[token]`. So the address arrives from HCA and nothing in this
product ever edits it.

If the popup let a maker type an address, that would be a second writer of
encrypted PII from a new surface, with no validation schema, no audit row and
no way for them to know it landed. Worse, the next sign in would overwrite it
from HCA, because `post_signin_profile_refresh` runs `take()` on every address
field and writes whatever the profile says. A maker who carefully typed their
shipping address into a buy popup would lose it on their next login, and the
prize would post to the old one.

The recipient token flow is the other address writer and it is left exactly
where it was. `submitRecipientAddressAction` writes to `PassportRecipient`, not
to `User`, keyed on the order's recipient token. Moving a step that runs after
the order email into a popup that runs before the payment would mean a maker
could buy a passport for a minor and never see the token flow, which is where
the photo, the date of birth and the emergency contact get collected and where
the legal name for the passport gets confirmed. That flow is load bearing and
it is not the shop's to absorb.

So the popup says what the address is and does two honest things about it: it
names the source ("the address on your Hack Club account"), and when there is
none it says so and says where to fix it. The fulfilment drawer already carries
the matching caveat for staff, that this is an HCA-verified claim and not a
confirmed shipping address for the prize.

### The empty state

Most makers will have no address, so the branch matters more than the happy
one. It says there is no address on the Hack Club account, says to add one
there and sign in again, and says that a passport still gets a confirmation
email. It does not render an empty `<address>`, and it does not say "unknown",
which reads as a bug.

Presence is decided by `addressLine1` alone. A row with a street but no city is
still an address worth showing, and hiding it would tell a maker who has done
the work that they have not.

## Notes go on the order, and fulfilment sees them

`ShopOrder.note` is the right field. `order-drawer.tsx:261-266` prints it as
"Buyer note:" for whoever is packing, and the fulfilment queue already passes it
through from `page.tsx:108`. Nothing had been writing it: `buyItemInTx` sets
`note: description ?? null`, and `buyShopItemAction` was passing a description
of "Bought 1 × Hacker Sticker Pack", which is a description, not a note.

The action now reads `note` off the form data, trims it, and caps it at 500
characters to match the `maxLength` on the textarea. With a note it becomes
`Bought 2 × Hacker Sticker Pack. Note: <the note>`, without one it is unchanged.
The description also lands on the `CreditTransaction` row through `spendCredits`,
which is the maker's own credit history, so a note is visible to them too.

For a passport the note is appended to the `PassportOrder.note` as well,
because a passport is fulfilled through `/admin/orders/[id]` rather than
through the shop queue, and a note that only reached one of the two would be a
note the fulfiller never sees.

The cap is a slice rather than a rejection. A maker who has written 600
characters has written something they meant, and the browser's `maxLength`
already stops them at 500 before this point. The slice is a backstop against a
crafted request, not a validation path.

## Quantity came back, in the popup

`15b7bdd` removed it, at the owner's request, on the grounds that asking for a
quantity on a card is friction. That reasoning still holds for a card. It does
not hold for a popup where the maker has chosen to look closely at one item, and
the owner asked for quantity there.

It is a native `<select name="quantity">`, for the reason `docs/FLOWS.md`
already gives: the value goes to a server action, and a custom combobox changes
what gets submitted.

The ceiling is the smallest of 5, `maxPerUser - owned`, and the stock count,
with a floor of 1 so the control is never empty. A passport is always 1 and its
select is disabled, so the maker can see the number rather than wonder where
the picker went. The server still enforces all of it in `buyItemInTx`; this is
about not offering a choice that will be refused.

The hint under the select says which limit is binding: "Up to 5 in one order."
when nothing is, "Up to 2 in one order. That is your limit." when the per-user
cap or the stock is, "One passport per order." for a passport, and "Nothing left
to order." when it is sold out.

## What was left alone

- **The empty shop state.** Still `<Card variant="square">`, per `DESIGN.md`. A
  card there is fine because there is no product in it to look at.
- **The passport orders list** below the grid, Track links and all.
- **The Hackatime banner.** Its wording changed from credits to stamps, see the
  next section.
- **`buyShopItemAction`'s rules.** Passports still force one, an active
  passport order still blocks another, `maxPerUser` is still `owned + quantity`
  in `shop.service.ts`. The action gained three lines for `note` and nothing
  else. No other action in `app/actions/me.ts` was touched.
- **The `Card` variant on the shop item.** Gone, on purpose. See "The item is a
  sticker".
- **Colour.** Every token used is `--govuk-*`. No new hex, no second palette.
- **`next/image`.** Still no SVG thumbnails; `next.config.ts` does not allow it
  and nothing here needs it.

## What I could not verify

- **Nothing was clicked.** No dev server was started, since one is already on
  port 3000 and a second causes an Auth.js redirect loop, and `/me/shop` needs
  a session with the auth bypass off. The popup's focus trap, focus restore,
  Escape, inert background, the quantity select reacting, the disabled button
  and the success banner are all reasoned from base-ui's contract and React's
  behaviour, not observed.
- **No server action was invoked.** The `note` plumbing into `ShopOrder.note`
  and `PassportOrder.note` has not run. No shop item or order was created,
  modified or deleted, and the database was not touched.
- **Screen reader behaviour is reasoned.** The `aria-label` composition and the
  label-plus-`aria-describedby` pairing on the quantity and notes controls are
  the correct patterns and match the shape `TicketDialog.test.tsx` pins, but
  nothing was checked in NVDA or VoiceOver.
- **The dimmed state has not been seen by a maker.** `opacity-55 grayscale` at
  55% is a judgement about legibility on a photograph that nobody has looked
  at. If it reads as too weak or too strong, that number is the thing to change.
- **`bunx tsc --noEmit` and `bun run lint` are clean for these files.** `tsc` is
  clean across the whole repo at the time of writing. `bun run lint` has 10
  warnings and 0 errors, none of them in `app/(site)/me/shop/`. `bun test
  --timeout 20000 "app/(site)/me/"` passes, 71 tests, including a new
  `ShopItemCard.test.tsx` that pins the markup with `renderToStaticMarkup`.

## Second pass: stamps, Zarathustra, and no card

Owner instruction, 2026-10-06, landing on top of everything above. Three things
changed and one existing decision was reversed.

## The currency is stamps

The maker-facing shop now says stamps. One stamp is one credit. This is a
rename and nothing else: `item.price` is untouched, `getBalance` is untouched,
no number moved, and `credits.service.ts` was not opened. The identifiers all
still say credit, because renaming a column, a service or a
`CreditTransaction` is a migration and a rename of a word in four JSX strings is
not.

The plural is worth spelling out. `stamps(n)` lives in its own two line module
so the card, the popup and the balance line cannot drift apart. It is called
from five places: the card badge, the dialog badge, `buyBlocker`'s shortfall,
the confirm button's total, and the shortfall line under the form. All five
previously hand rolled `${n} credit${n === 1 ? "" : "s"}`, which is exactly the
kind of thing that produces "1 credits" the day someone is in a hurry.

`app/(site)/me/page.tsx`, `MessageEnvelope.tsx` and `ProjectCard.test.tsx` also
say credits. They are maker facing and they were confirmed out of scope, so they
still do. `/me` and `/me/shop` now disagree about the name of the currency. That
is a known inconsistency, not an oversight, and it should be closed in one pass
rather than two.

## The heading is set in Zarathustra

The Shop h1 carries `font-hc` and no longer carries `font-bold`. `font-bold`
went because the landing page does not bold its Zarathustra: it is a display
face and a synthesised bold on it looks wrong. `text-3xl sm:text-4xl` stayed,
this is a page heading and not a hero.

The footer's `.ft-madewith .font-hc { font-family: inherit; }` rule is gone.
`rework.css` is 143 lines now and the only `font-family` in it is
`.ft-heading { font-family: inherit }`, which is scoped to a footer class the
shop page does not render. So nothing in the site stylesheet competes with
`font-hc` on this page and the class is not being cancelled.

## The balance line

`{balance} credits` is now `{balance} stamp` or `{balance} stamps` through the
same helper. A balance of exactly 1 is rare but it happens, usually the morning
after a Hackatime link lands with a small first payout, and it is the case the
plural gets wrong.

## The item is a sticker, and the card is gone

This reverses the previous section. The owner does not want a card around each
item, so `<Card variant="square">` is gone from the grid and there is now no
border, no background and no box around any product. The `DialogTrigger` is the
item, a plain `<button>` with `flex-col items-center gap-3 text-center`.

Each item is a centred grayscale cutout with a soft white halo, the name
centred directly underneath, then a small black rectangular badge with white
uppercase text, then the blocker sentence if there is one. The grid is
`gap-x-8 gap-y-14`, or `lg:gap-x-12`, because the halo needs room to bleed
into and a tight gap clips it.

### Why a drop-shadow and not a border

The sticker edge is a filter chain on the `<img>`, not a border and not a
`box-shadow`:

```
grayscale(1)
drop-shadow(0 0 2px rgb(255 255 255))
drop-shadow(0 0 8px rgba(255 255 255, 0.9))
drop-shadow(0 1px 2px rgba(11, 12, 12, 0.4))
```

A `drop-shadow` filters the rendered image including its alpha, so the shadow is
the shape of the cutout. A CSS border or a `box-shadow` follows the border box,
which for an `object-contain` image is the whole square, so a white ring around
a rectangle is not a sticker edge and looks like one when you look at it closely
enough. That is the whole reason the filter and not the obvious alternative.

The frame around the image is `p-8 sm:p-10` inside an `aspect-square`. That
padding is the glow's headroom: `drop-shadow` output is not clipped to the
element box by default in most engines but it is cheap insurance and it stops
neighbouring halos touching when the grid gets tight. The frame also carries
`opacity-55` when the item is unaffordable, so the dim applies to the cutout and
its halo together.

The fourth shadow is a soft black one underneath the white. A sticker has a
white border and then a thin dark line where it lifts off the page, and pure
white glow on a white background is invisible. `--govuk-black` at 40% gives that
edge without introducing a second palette value.

### The images are not grayscale, and that is a deliberate loss

Checked rather than assumed. I decoded every candidate shop image in `public/`
and measured how many opaque pixels have any chroma at all. `stuff/casio.png` is
18% coloured with a spread of 37, `stuff/passport.png` is 84% coloured with a
spread of 210, `stuff/neo.png` 79% at 242, `stuff/boarding_pass.png` 71% at 210,
`heidi.png` is 100% coloured. None of them are grayscale. `stuff/barnav.png` is
the least coloured at 16%.

So `grayscale(1)` is not redundant here, it is flattening real colour on
purpose. The owner asked for a grayscale cutout grid and a passport cover and a
sticker pack in colour would break the grid's calm. Flagging it because it is a
loss and because the shop's images are uploaded through the admin panel to R2,
so the images actually live on an admin who uploads them. If a future upload is
a colourful photo the grid will look worse, not better, and the fix is at
upload time rather than in the card.

Grayscale and dimming are separate and both stay. Every image is grayscale
whether or not the maker can afford it. Only `opacity-55` marks the
unaffordable state, which is what makes it legible to a maker who cannot
separate the two at a glance.

### Accessibility did not get thinner

- The blocker sentence is still a visible `<span>` under the badge and still in
  the `aria-label`. Both are tested.
- The price is in three places: the badge text, the `aria-label` and the
  dialog's badge. The badge is not the only carrier.
- The whole item is still the `DialogTrigger`, so it is still one `<button>`,
  still `aria-haspopup="dialog"`, still focusable, still clickable when the
  maker cannot afford it. There is no `aria-hidden` anywhere in the card.
- The blocker `<span>` is always rendered, with `min-h-9`, empty when there is
  nothing to say. It reserves its height so an affordable item and a blocked one
  sit on the same baseline in the grid, and it is not `aria-hidden`, because a
  screen reader reading the `aria-label` needs the visible text to match it.
- The button still gets the global `button:focus-visible` outline from
  `globals.css`, which is a `3px` yellow outline plus a black edge. It is a
  bare button now, so that global rule is what marks the focus, and it is worth
  knowing the item has no card to draw a ring around.

### Where the new spec fought what was already there

The previous section's "the affordability treatment is `opacity-55 grayscale`
on the image frame and nothing else" no longer holds. Greyscale is now
unconditional and only `opacity-55` is conditional. The intent is unchanged, the
mechanism moved, and the previous `bg-govuk-grey-1` image ground is gone with the
card, so a transparent PNG now sits on the page's white rather than on grey.

The popup still shows the description, the quantity, the address, the notes and
the confirm button. Only its left column changed, from a grey square with the
name and price beneath to the same centred cutout and badge as the grid.
