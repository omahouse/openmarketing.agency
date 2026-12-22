/**
 * The contract every OMA MCP tool follows. Tools call the same `lib/server` functions as Console's server
 * actions, route handlers and pages, so an MCP client can do everything the signed-in Console can.
 *
 * `covers` names the Console entry points a tool stands for; `tests/mcp-parity.test.ts` fails when a server
 * action, route handler method or page is neither covered by a tool nor listed in an area's `excluded` map.
 *   action:app/actions/<file>.ts#<export>
 *   route:app/api/<path>/route.ts#<METHOD>
 *   page:app/<path>/page.tsx
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { unwrapKeepAlive } from "../../keepalive";
import type { WidgetName } from "./apps";
import type { McpPrincipal } from "./keys";

export type ToolContext = {
  principal: McpPrincipal;
  /** The installation owner the key belongs to, in the shape `getSessionUser` returns. */
  user: { id: string; email: string };
  /** Aborted when the MCP client cancels the call or disconnects. */
  signal: AbortSignal;
  /** The Console origin the owner opens links on. */
  consoleOrigin?: string;
};

export type ConsoleTool<Shape extends z.ZodRawShape = z.ZodRawShape> = {
  /** snake_case, unique across every area. */
  name: string;
  title: string;
  /** What it does, when to use it, and the ids it needs and where to find them. */
  description: string;
  /** `read` tools are available to every key; `write` tools need `oma:write`. */
  access: "read" | "write";
  /** Deletes, drops or publishes something that is not trivially undone. */
  destructive?: boolean;
  idempotent?: boolean;
  /** Reaches beyond OMA (a social network, a vendor sign-in, the public web). */
  openWorld?: boolean;
  input: Shape;
  covers: string[];
  /**
   * The MCP Apps widget (`ui://oma/<app>`) that MCP Apps hosts render for this tool's result. A tool with a widget also
   * returns its result as `structuredContent` (arrays wrapped as `{ items }`); the text content stays as it is.
   */
  app?: WidgetName;
  /**
   * Who may call the tool, for MCP Apps hosts (`_meta.ui.visibility`); default both. `["app"]` hides a helper tool
   * from the model while widgets on this server can still call it.
   */
  appVisibility?: Array<"model" | "app">;
  run(input: z.infer<z.ZodObject<Shape>>, context: ToolContext): Promise<unknown>;
};

export function defineTool<Shape extends z.ZodRawShape>(tool: ConsoleTool<Shape>): ConsoleTool<Shape> {
  return tool;
}

/** One area's tools, plus Console entry points it deliberately leaves out, each with the reason. */
export type ToolArea = { tools: ConsoleTool[]; excluded?: Record<string, string> };

/** A result with pictures the client should see as MCP image content, not as base64 text. */
export class ToolResultWithImages {
  constructor(readonly value: unknown, readonly images: Array<{ data: string; mimeType: string }>) {}
}

const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/;

/** Return `value` with each `data:image/...;base64,` URL attached as an image (non-image values are ignored). */
export function withImages(value: unknown, dataUrls: unknown[]): ToolResultWithImages {
  const images = dataUrls.flatMap((url) => {
    const match = typeof url === "string" ? DATA_URL.exec(url) : null;
    return match ? [{ mimeType: match[1], data: match[2] }] : [];
  });
  return new ToolResultWithImages(value, images);
}

/** A failure the MCP client should see as written: the same copy Console shows the owner. */
export class McpToolError extends Error {
  constructor(message: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = "McpToolError";
  }
}

/** Reject a failed `{ error }`/`{ ok: false, message }` result an action-style helper returned instead of throwing. */
export function unwrapResult<T>(result: T): T {
  if (result && typeof result === "object") {
    const value = result as { error?: unknown; ok?: unknown; message?: unknown; code?: unknown };
    if (typeof value.error === "string" && value.error) {
      throw new McpToolError(value.error, typeof value.code === "string" ? { code: value.code } : undefined);
    }
    if (value.ok === false) throw new McpToolError(typeof value.message === "string" ? value.message : "The request failed.");
  }
  return result;
}

/** Refresh the Console pages a write changed, as the server action does. Outside a request scope this is a no-op. */
export function refreshConsole(...paths: Array<string | [string, "page" | "layout"]>) {
  for (const path of paths) {
    try {
      if (Array.isArray(path)) revalidatePath(path[0], path[1]);
      else revalidatePath(path);
    } catch {
      // Tests and scripts call tools without Next.js's static generation store.
    }
  }
}

const INTERNAL_ORIGIN = "http://oma.internal";

/**
 * Call a Console route handler body that takes an injected owner getter (for example
 * `ownerTimeZoneResponse(request, getSessionUser)`) as the owner, then decode its JSON answer.
 * The request is same-origin so `sameOriginPost` accepts it, exactly as the Console's own fetch is.
 */
export async function callConsoleHandler(
  handler: (request: Request, getOwner: () => Promise<{ id: string; email: string } | null>) => Response | Promise<Response>,
  context: ToolContext,
  init: { method?: string; path: string; query?: Record<string, string | number | boolean | undefined>; body?: unknown },
): Promise<unknown> {
  const url = new URL(init.path, INTERNAL_ORIGIN);
  for (const [key, value] of Object.entries(init.query ?? {})) if (value !== undefined) url.searchParams.set(key, String(value));
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  const request = new Request(url, {
    method,
    headers: {
      Origin: INTERNAL_ORIGIN,
      "Sec-Fetch-Site": "same-origin",
      Accept: "application/json",
      ...(init.body !== undefined && { "Content-Type": "application/json" }),
    },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
    signal: context.signal,
  });
  const response = await unwrapKeepAlive(await handler(request, async () => context.user));
  return readHandlerResponse(response);
}

/** Decode a route handler's JSON answer; a non-2xx status becomes the handler's own error copy. */
export async function readHandlerResponse(response: Response): Promise<unknown> {
  if (response.status === 204) return { ok: true };
  const text = await response.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (response.ok) return body ?? { ok: true };
  const value = body as { error?: unknown; detail?: unknown; message?: unknown } | null;
  const message = [value?.error, value?.message, value?.detail].find((item) => typeof item === "string" && item);
  throw new McpToolError(typeof message === "string" ? message : `The request failed (${response.status}).`, { status: response.status });
}
