import { handleThesisRequest } from "@/lib/thesisAdmin/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// signed server-to-server calls, no cookies: verified in lib/thesisAdmin/verify.ts
function handle(request: Request): Promise<Response> {
  return handleThesisRequest(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
