import { getCurrentUserWithRole } from "@/lib/org";
import { storeImageUpload, isR2Enabled } from "@/lib/r2";
import { rateLimit, rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { handleImageUpload } from "@/lib/image-upload-handler";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return handleImageUpload(request, {
    getUser: getCurrentUserWithRole,
    isEnabled: isR2Enabled,
    checkIp: (req) => rateLimit(req, { ...RATE_LIMITS.uploads, failClosed: true }),
    checkUser: (id) => rateLimitIdentifier(id, { ...RATE_LIMITS.uploadUser, failClosed: true }),
    store: storeImageUpload,
  });
}
