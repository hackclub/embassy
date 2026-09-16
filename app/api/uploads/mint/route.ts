import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserWithRole } from "@/lib/org";
import { createImageUpload, isR2Enabled } from "@/lib/r2";

const mintSchema = z.object({
  contentType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  prefix: z.enum(["thumbnails", "journals"]),
});

export async function POST(request: Request) {
  const user = await getCurrentUserWithRole();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isR2Enabled()) {
    return NextResponse.json(
      { error: "Image uploads are not configured." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = mintSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid upload request." }, { status: 400 });
  }

  try {
    const slot = await createImageUpload({
      userId: user.id,
      contentType: parsed.data.contentType,
      sizeBytes: parsed.data.sizeBytes,
      prefix: parsed.data.prefix,
    });
    return NextResponse.json(slot);
  } catch (e) {
    const message = e instanceof Error ? e.message : "mint failed";
    const status =
      message === "INVALID_IMAGE_TYPE" || message === "INVALID_IMAGE_SIZE"
        ? 400
        : 500;
    return NextResponse.json(
      {
        error:
          message === "INVALID_IMAGE_TYPE"
            ? "Only PNG, JPEG, WebP, GIF, or AVIF images are allowed."
            : message === "INVALID_IMAGE_SIZE"
              ? "Image is too large (maximum 5 MB)."
              : "Couldn't prepare the upload. Try again.",
      },
      { status },
    );
  }
}
