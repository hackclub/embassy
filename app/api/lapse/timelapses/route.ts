import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/org";
import { fetchMyTimelapses, getLinkedAccount, isLapseConfigured } from "@/lib/lapse";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "signin_required" }, { status: 401 });

  // Keys are placeholders until Embassy is registered with a Lapse admin; the
  // picker shows "not set up yet" instead of a broken connect loop.
  if (!isLapseConfigured()) {
    return NextResponse.json({ error: "unconfigured" }, { status: 503 });
  }

  const linked = await getLinkedAccount(user.id);
  if (!linked) return NextResponse.json({ error: "link_required" }, { status: 409 });

  const url = new URL(request.url);
  const page = await fetchMyTimelapses(linked.accessToken, {
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: 24,
  });
  if (!page) return NextResponse.json({ error: "Couldn't reach Lapse. Try again." }, { status: 502 });

  // Timelapse rows are returned verbatim; the picker types only the fields it
  // renders, so nothing here needs reshaping.
  return NextResponse.json({ timelapses: page.timelapses, nextCursor: page.nextCursor }, { status: 200 });
}
