/** Starts a chat file too big for one request; the composer then sends its parts to `uploads/[id]`. */

import { startUpload } from "@/lib/server/uploads";

export function POST(request: Request) {
  return startUpload(request, "chat");
}
