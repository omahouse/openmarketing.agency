/** The Console's origin for the connect page and its action, which have request headers but no Request. */

import { headers } from "next/headers";

import { requestConsoleOrigin } from "../keys-http";

export async function pageConsoleOrigin(): Promise<string> {
  return requestConsoleOrigin({ url: "http://localhost", headers: await headers() });
}
