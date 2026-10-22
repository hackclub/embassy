# lib subdirectories

Three directories that do not fit the rest of `lib/`. `lib/services/` is a
layer, `lib/email/` is one subsystem, `lib/pixel/` is on its way out.

## lib/services/

Business logic with the framework lifted out: `credits`, `shop`,
`fulfillment`, `order`, `retention`, `raffle`, `streak-leaderboard`,
`admin-attention`, `email`. Callers in `app/actions/` own the audit rows.

## lib/email/

Provider pick plus delivery log (`lib/email/`); templates and queue in
`lib/services/email.service.ts`. Entry point is `deliverOrderEmail`;
`processEmailQueue` drains pending/failed rows from cron and the admin button.

## lib/pixel/

Pixel-art treatment, being retired rather than repaired. Live: `greeting`,
`dither`, `gliderSim` via `/me` pages. Dead: `PixelBlast`, `pixelTrail`,
`LandingPixelBackground`, `FooterDither` and the static `ditherBand` path.
