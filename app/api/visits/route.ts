import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { BodyTooLargeError, readBodyWithLimit } from "@/lib/http";
import { RATE_LIMITS, rateLimit } from "@/lib/rate-limit";
import logger from "@/lib/logger";
import {
	normalizeVisitPath,
	normalizeVisitorId,
	visitCookie,
	visitCookieMaxAgeSeconds
} from "@/lib/visits";

export const runtime = "nodejs";

const visitBodyMaxBytes = 512;

function noContent() {
	return new NextResponse(null, { status: 204 });
}

export async function POST(request: Request) {
	const quota = await rateLimit(request, RATE_LIMITS.visits);
	if (!quota.allowed) return noContent();

	let body: unknown;
	try {
		body = JSON.parse(
			new TextDecoder().decode(await readBodyWithLimit(request, visitBodyMaxBytes))
		);
	} catch (error) {
		if (!(error instanceof BodyTooLargeError) && !(error instanceof SyntaxError)) throw error;
		return noContent();
	}

	const rawPath = (body as { path?: unknown } | null)?.path;
	const path = normalizeVisitPath(typeof rawPath === "string" ? rawPath : null);
	if (!path) return noContent();

	const jar = await cookies();
	const cookieVisitorId = normalizeVisitorId(jar.get(visitCookie)?.value);
	const visitorId = cookieVisitorId ?? crypto.randomUUID();
	const response = noContent();
	if (!cookieVisitorId) {
		response.cookies.set({
			name: visitCookie,
			value: visitorId,
			maxAge: visitCookieMaxAgeSeconds,
			httpOnly: true,
			sameSite: "lax",
			path: "/",
			secure: process.env.NODE_ENV === "production"
		});
	}

	let userId: string | null = null;
	try {
		const session = await auth();
		userId = session?.user?.id ?? null;
	} catch {
		userId = null;
	}

	try {
		await prisma.pageView.create({ data: { visitorId, userId, path } });
	} catch (error) {
		logger.warn(
			{ err: error instanceof Error ? error.message : String(error) },
			"page_view_write_failed"
		);
	}

	return response;
}
