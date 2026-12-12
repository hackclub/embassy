import { handleThesisRequest } from "@/lib/thesisAdmin/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// signed server-to-server calls, no cookies: verified in lib/thesisAdmin/verify.ts
export const GET = handleThesisRequest;
export const POST = handleThesisRequest;
export const PUT = handleThesisRequest;
export const PATCH = handleThesisRequest;
export const DELETE = handleThesisRequest;
