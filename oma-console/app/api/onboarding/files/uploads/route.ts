/** Starts a kept file too big for one request (up to 1 GB); the form then sends its parts to `uploads/[id]`. */

import { startUpload } from "@/lib/server/uploads";

export function POST(request: Request) {
  return startUpload(request, "onboarding");
}
