/** Saves one part of a kept file sent in parts, and says how much of it the agent holds, or where it saved the file. */

import { saveUploadPart } from "@/lib/server/uploads";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return saveUploadPart(request, (await params).id, "onboarding");
}
