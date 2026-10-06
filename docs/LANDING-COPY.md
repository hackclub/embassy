# Landing page copy

Written 2026-10-06. Source carries no comments (`CODE_STYLE.md`), so the reasoning
behind the landing copy lives here.

## Where the copy lives

The landing page is `app/(site)/page.tsx`. That file holds layout only. Every
user-visible string on the page is imported from `content/`:

- `content/home.json` supplies `metaTitle`, `heroIntro`, `faqSectionIntro` and
  `featuredSectionIntro`. `metaTitle` is also read by `app/layout.tsx:6`.
- `content/faq-links.json` is the FAQ list. Each entry is `{ q, desc }` and is
  rendered as an `h3` plus a `p`.
- `content/featured.json` is the Featured column. Each entry is
  `{ title, desc, img }`, plus an optional `links` array.

To change landing copy, edit the JSON. Editing the TSX is for structure changes
only. Copy added directly to the TSX drifts out of the content files and is hard
to find later.

## Featured card links

A featured entry may carry a `links` array of `{ label, href, external }`. The
renderer turns each one into a real `<a>` below the description. `label` is both
the visible text and the accessible name, so it has to make sense out of context:
a screen reader user tabbing through the column should not hear the same vague
phrase twice. `external: true` adds `target="_blank"` and
`rel="noopener noreferrer"`. Mailto links leave `external` off and do not open a
new tab.

`desc` is rendered as plain text. It is not markdown and it is not
`dangerouslySetInnerHTML`, so markdown link syntax inside `desc` shows up as
literal brackets and parens. Anything that needs to be a link belongs in
`links`.

## Em dashes

The owner asked for em dashes to be removed from the landing page, so all of
them became commas. The landing surface is `content/*.json`,
`app/(site)/page.tsx`, `app/(site)/landing/**`, `app/components/Footer.tsx` and
`app/components/Feedback.tsx`. That surface is now free of U+2014, U+2013 and
U+2015.

One en dash remains outside that surface, in the `<title>` template at
`app/layout.tsx:114`. It is browser chrome rather than page copy, and it sits in
a file this change did not touch.

## The Support card and the Slack link

The third Featured card used to be titled "Hack Club Slack" and pointed at
`#embassy`. It is now titled "Support" and the email is the link.

There is no Slack join URL or `#embassy` channel ID anywhere in this repository.
A search across `app/`, `lib/`, `content/` and `docs/` turned up Slack avatar
CDN references and nothing else. The only channel IDs in the docs belong to
different channels, `#embassy-internals` (`C0BNYUHR0KU`) and `#hq-ari-embassy`
(`C0BAHA31BPW`). The one `#embassy` mention in `docs/ROADMAP.md:406` carries a
message timestamp, not a channel ID.

So the card links `mailto:passports@hackclub.com` and mentions `#embassy` as
plain text. The alternative was to build a deep link from a guessed channel ID,
which would either 404 or, worse, resolve to the wrong channel. A dead or wrong
link is a worse outcome than an unlinked channel name.

If someone with access to the workspace can supply the real `#embassy` channel
ID or the workspace join URL, adding it is a data change: append an entry to
`links` with `external: true`. No code change is needed.

## The review timing FAQ

"How long do reviews take?" previously promised patience and mentioned exams. It
now says reviews happen as projects come in and depends on getting ID and
Passport shipments delivered.

The replacement text the owner supplied contained an em dash, which contradicts
the em dash removal. It became a comma, so the sentence reads:

> We review as projects come in and we can get shipments of ID and Passports
> delivered, so as timely as we can realistically do!

The comma keeps the original rhythm. A full stop would split the clause off and
lose the connection between shipping delays and review speed.

No test asserts on `content/faq-links.json`.
