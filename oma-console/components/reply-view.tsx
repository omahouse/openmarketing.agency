"use client";

/**
 * Draws the OpenUI program of a team-lead reply with the reply library. A program that draws nothing once the reply
 * is complete, or that throws while drawing, leaves one plain line instead: the person never sees its source.
 */

import { ThemeProvider } from "@openuidev/dashboard-library";
import { BuiltinActionType, Renderer, type ActionEvent, type OpenUIError, type ParseResult } from "@openuidev/react-lang";
import { Component, useCallback, useState, type ReactNode } from "react";

import { analyticsTheme } from "@/lib/analytics-theme";
import { replyLibrary } from "@/lib/reply-library";

import { sourceLink, useReplyBlocks } from "./reply-blocks";

const unshown = "This part of the reply couldn’t be shown.";

/** The model's slips, such as a value a prop doesn't take: the program still draws, so they are warnings. */
const slipped = (errors: OpenUIError[]) => {
  if (errors.length) console.warn("[reply]", errors.map(({ source, code, message }) => `${source}/${code}: ${message}`).join("\n"));
};

class DrawGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <p className="rb-note">{unshown}</p> : this.props.children;
  }
}

export function ReplyView({ source, streaming }: { source: string; streaming: boolean }) {
  const [empty, setEmpty] = useState(false);
  const parsed = useCallback((result: ParseResult | null) => setEmpty(!result?.root), []);
  const ask = useReplyBlocks()?.ask;
  const act = useCallback((event: ActionEvent) => {
    const step = replyAction(event);
    if (!step) return;
    if (step.kind === "say") ask?.(step.text);
    else if (step.inside) window.location.assign(step.href);
    else window.open(step.href, "_blank", "noopener,noreferrer");
  }, [ask]);
  if (!streaming && empty) return <p className="rb-note">{unshown}</p>;
  return <div className="rb-reply">
    {/* A finished program gets a fresh guard, so a slip while it streamed in does not hide it. */}
    <DrawGuard key={streaming ? "streaming" : source}>
      {/* Charts and numbers draw in the Harbor theme campaign Results use. */}
      <ThemeProvider lightTheme={analyticsTheme}>
        <Renderer response={source} library={replyLibrary} isStreaming={streaming} publishObservability={false} onParseResult={parsed}
          onError={slipped} onAction={act} />
      </ThemeProvider>
    </DrawGuard>
  </div>;
}

/** A field's value as a person would write it. */
function said(value: unknown): string {
  if (Array.isArray(value)) return value.map(said).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, on]) => on === true ? [key] : on ? [`${key} ${said(on)}`] : []).join(", ");
  }
  return value === null || value === undefined ? "" : String(value);
}

/**
 * What a press in a reply does: send the person's next message (a button's words, with the values of the form it
 * submits), or open a Console page or a web page. Anything else does nothing.
 */
export function replyAction(event: ActionEvent): { kind: "say"; text: string } | { kind: "open"; href: string; inside: boolean } | null {
  if (event.type === BuiltinActionType.OpenUrl) {
    const link = sourceLink(typeof event.params.url === "string" ? event.params.url : undefined);
    return link ? { kind: "open", ...link } : null;
  }
  if (event.type !== BuiltinActionType.ContinueConversation) return null;
  const fields = event.formName ? event.formState?.[event.formName] ?? event.formState : event.formState;
  const lines = fields && typeof fields === "object"
    ? Object.entries(fields as Record<string, unknown>).flatMap(([name, entry]) => {
      const value = said(entry && typeof entry === "object" && "value" in entry ? (entry as { value: unknown }).value : entry);
      return value ? [`- ${name}: ${value}`] : [];
    })
    : [];
  const text = [event.humanFriendlyMessage.trim(), lines.join("\n")].filter(Boolean).join("\n\n");
  return text ? { kind: "say", text } : null;
}
