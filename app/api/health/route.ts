import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      { status: "healthy", timestamp: new Date().toISOString() },
      { status: 200 }
    );
  } catch (error) {
    // TEMP DEBUG: surface the real DB error — the 503 alone hides whether
    // this is a connection refusal, auth failure, or query error.
    console.error(
      "[health] db probe failed:",
      error instanceof Error ? error.message : String(error),
    );
    return NextResponse.json(
      { status: "unhealthy", timestamp: new Date().toISOString() },
      { status: 503 }
    );
  }
}