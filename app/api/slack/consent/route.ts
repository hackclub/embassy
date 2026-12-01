import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { setSlackConsent } from "@/lib/services/slack-consent.service";
import { verifySlackConsentToken } from "@/lib/slack-consent-token";

export const dynamic = "force-dynamic";

function render(title: string, body: string): NextResponse {
  return new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1.5rem;line-height:1.6"><h1 style="font-size:1.25rem">${title}</h1><p>${body}</p></body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const userId = url.searchParams.get("uid") ?? "";
  const token = url.searchParams.get("token") ?? "";
  const stop = url.searchParams.get("action") !== "resume";

  if (!verifySlackConsentToken(userId, token)) {
    return render("This link is not valid", "Open your Embassy dashboard to manage update DMs.");
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) {
    return render("This link is not valid", "Open your Embassy dashboard to manage update DMs.");
  }

  await setSlackConsent(userId, stop ? "DENIED" : "ALLOWED", "link", {
    clearUnreachable: !stop,
  });

  const other = stop ? "resume" : "stop";
  const link = `${url.origin}/api/slack/consent?uid=${encodeURIComponent(userId)}&token=${encodeURIComponent(token)}&action=${other}`;

  return stop
    ? render(
        "You're unsubscribed from update DMs",
        `Project review results will still arrive here. <a href="${link}">Turn update DMs back on</a>.`,
      )
    : render(
        "Update DMs are back on",
        `You can stop them again any time. <a href="${link}">Stop update DMs</a>.`,
      );
}
