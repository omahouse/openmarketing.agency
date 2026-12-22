/**
 * What an error report may carry to PostHog's error tracking: the error's class and where in the Console's own build it
 * happened. Never its message, a value or a path on the host: those can quote a draft, a link or a key.
 */

export const MESSAGE_WITHHELD = "Message not sent";
const OTHER = "other";
const LIMIT = 50;

type Properties = Record<string, unknown>;
type Frame = { platform: "custom"; lang: "javascript"; function: string; filename: string; lineno: number; colno: number; in_app: boolean; resolved: true };
export type ExceptionReport = Properties & { $exception_fingerprint: string };

const isRecord = (value: unknown): value is Properties => typeof value === "object" && value !== null && !Array.isArray(value);
const className = (name: unknown) => typeof name === "string" && /^[A-Za-z_$][\w$]{0,79}$/.test(name) ? name : "Error";

/** A file as the Console ships it. Anything else (a browser extension, a path on the host) is `other`. */
function shippedFile(file: string): { filename: string; in_app: boolean } {
  const path = file.replaceAll("\\", "/").split(/[?#]/)[0];
  if (/^node:[\w/]+$/.test(path)) return { filename: path, in_app: false };
  for (const [folder, inApp] of [["/node_modules/", false], ["/_next/static/", true], ["/.next/", true]] as const) {
    const at = path.lastIndexOf(folder);
    if (at >= 0) return { filename: path.slice(at + 1), in_app: inApp };
  }
  return { filename: OTHER, in_app: false };
}

function frame(name: unknown, file: string, line: unknown, column: unknown): Frame {
  const { filename, in_app } = shippedFile(file);
  return {
    platform: "custom", lang: "javascript", filename, in_app, resolved: true, lineno: Number(line) || 0, colno: Number(column) || 0,
    function: filename !== OTHER && typeof name === "string" && /^[\w$.<>[\] ?]{1,120}$/.test(name) ? name : OTHER,
  };
}

/** The steps of a Node stack trace, the failing one last, as PostHog reads them. */
export function stackFrames(stack: string): Frame[] {
  return stack.split("\n").flatMap((line) => {
    const step = /^\s*at (?:async )?(.+)$/.exec(line)?.[1];
    // Route groups put parentheses in a path, so the name ends at the first " (".
    const named = step?.endsWith(")") ? /^(.*?) \((.*)\)$/.exec(step) : null;
    const place = /^(.*):(\d+):(\d+)$/.exec(named ? named[2] : step ?? "");
    return place ? [frame(named?.[1] ?? "<anonymous>", place[1], place[2], place[3])] : [];
  }).slice(0, LIMIT).reverse();
}

/** The properties of a report. One issue is one kind of error on one page or route, so it stays one issue across releases. */
export function exceptionReport(type: unknown, frames: Frame[], { part, route }: { part: string; route: string }): ExceptionReport {
  const name = className(type);
  return {
    $exception_list: [{ type: name, value: MESSAGE_WITHHELD, mechanism: { type: "generic", handled: false, synthetic: false }, stacktrace: { type: "raw", frames } }],
    $exception_level: "error", $exception_fingerprint: `console:${part}:${name}:${route}`,
    $issue_name: `console: ${name} on ${route}`, $issue_description: `In the ${part}`, part, route,
  };
}

/** Rewrites the browser library's own report to the fields above, or null when nothing in it is the Console's code. */
export function browserReport(properties: Properties): ExceptionReport | null {
  const list = Array.isArray(properties.$exception_list) ? properties.$exception_list : [];
  const first: unknown = list[0];
  if (!isRecord(first)) return null;
  const steps = isRecord(first.stacktrace) && Array.isArray(first.stacktrace.frames) ? first.stacktrace.frames : [];
  const frames = steps.filter(isRecord).slice(-LIMIT).map((step) => frame(step.function, String(step.filename ?? ""), step.lineno, step.colno));
  if (!frames.some(({ in_app }) => in_app)) return null;
  return exceptionReport(first.type, frames, { part: "browser", route: String(properties.$pathname ?? "/") });
}
