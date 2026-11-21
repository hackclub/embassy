import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import {
	normalizeVisitPath,
	normalizeVisitorId,
	visitCookie,
	visitCookieMaxAgeSeconds
} from "@/lib/visits";

export const runtime = "nodejs";

function noContent() {
	return new NextResponse(null, { status: 204 });
}

export async function POST(request: Request) {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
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
