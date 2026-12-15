"use client";

/**
 * OpenUI's chat components as the OMA Chat library draws them: quiet white surfaces with a hairline, the composer's
 * warm grey for fields and soft buttons, a black bevelled primary, and colour only where a state matters. Each takes
 * the props its OpenUI component takes (`lib/reply-library.tsx` gives them to the model). A press goes through
 * OpenUI's own action: by default the button's words become the person's next message (see `ReplyView`).
 * Their styles are in `reply-blocks.css`.
 */

import {
  ArrowRight, BarChart3, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Clock, Copy, DollarSign,
  Eye, FileText, Flag, Globe, Hand, Heart, Image as Picture, Info, Lightbulb, Link2, Lock, Mail, MessageCircle,
  MousePointerClick, Pencil, Plus, RefreshCw, Rocket, Search, Send, Settings, Star, Target, ThumbsUp, Trash2, TrendingDown,
  TrendingUp, TriangleAlert, User, Users, Video, X, type LucideIcon,
} from "lucide-react";
import { useFormName, useFormValidation, useIsStreaming, useTriggerAction } from "@openuidev/react-lang";
import { createElement, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { MarkdownContent } from "@/components/workspace-document";

/* Icons: the OMA icon set, by the kebab-case names OpenUI uses. */

export const chatIcons: Record<string, LucideIcon> = {
  check: Check, x: X, close: X, alert: TriangleAlert, "triangle-alert": TriangleAlert, info: Info, "circle-alert": CircleAlert,
  "trending-up": TrendingUp, "trending-down": TrendingDown, target: Target, flag: Flag, clock: Clock, calendar: CalendarDays,
  users: Users, user: User, mail: Mail, message: MessageCircle, video: Video, image: Picture, doc: FileText, "file-text": FileText,
  link: Link2, search: Search, globe: Globe, eye: Eye, click: MousePointerClick, "thumbs-up": ThumbsUp, heart: Heart,
  star: Star, money: DollarSign, idea: Lightbulb, launch: Rocket, rocket: Rocket, hand: Hand, lock: Lock, pencil: Pencil,
  edit: Pencil, plus: Plus, chart: BarChart3, "bar-chart": BarChart3, "arrow-right": ArrowRight, "chevron-right": ChevronRight,
  send: Send, trash: Trash2, refresh: RefreshCw, settings: Settings, copy: Copy,
};

/** The icon an OpenUI `Icon(name)` element, or a bare name, stands for; the chart icon when the set doesn't have it. */
export function chatIcon(value: unknown): LucideIcon {
  const name = typeof value === "string" ? value
    : value && typeof value === "object" && "props" in value ? (value as { props?: { name?: unknown } }).props?.name : undefined;
  return (typeof name === "string" && chatIcons[name.toLowerCase()]) || BarChart3;
}

/** Draws an icon of the set, hidden from screen readers: the words beside it carry its meaning. */
export function glyph(icon: unknown, size: number, strokeWidth = 2) {
  return createElement(chatIcon(icon), { size, strokeWidth, "aria-hidden": true });
}

/* Buttons */

type ButtonSize = "extra-small" | "small" | "medium" | "large";
const iconSizes: Record<ButtonSize, number> = { "extra-small": 13, small: 15, medium: 16, large: 18 };

/** What a press does, as OpenUI's own Button does it: a form's primary button checks the form first. */
function usePress(label: string, action: unknown, primary: boolean) {
  const trigger = useTriggerAction();
  const formName = useFormName();
  const validation = useFormValidation();
  const streaming = useIsStreaming();
  return {
    streaming,
    press: () => {
      if (validation && primary && !validation.validateForm()) return;
      void trigger(label, formName, action as Parameters<typeof trigger>[2]);
    },
  };
}

export function ChatButton({ label, action, variant = "primary", type = "normal", size = "medium" }: {
  label: string; action?: unknown; variant?: string; type?: string; size?: ButtonSize;
}) {
  const { press, streaming } = usePress(label, action, variant === "primary");
  // A half-written reply can't be acted on.
  return <button type="button" className="rb-button" data-variant={variant} data-type={type} data-size={size}
    disabled={streaming} onClick={press}>
    {label}{variant === "tertiary" && <span aria-hidden="true">→</span>}
  </button>;
}

export function ChatButtons({ direction = "row", children }: { direction?: string; children: ReactNode }) {
  return <div className="rb-buttons" data-direction={direction}>{children}</div>;
}

export function ChatIconButton({ name, icon, action, variant = "secondary", size = "medium", shape = "square" }: {
  name: string; icon: unknown; action?: unknown; variant?: string; size?: ButtonSize; shape?: string;
}) {
  const { press, streaming } = usePress(name, action, false);
  return <button type="button" className="rb-icon-button" data-variant={variant} data-size={size} data-shape={shape}
    aria-label={name} title={name} disabled={streaming} onClick={press}>
    {glyph(icon, iconSizes[size] ?? 16)}
  </button>;
}

/* Data display */

export function ChatTag({ text, icon, size = "sm", variant = "neutral" }: { text: string; icon?: unknown; size?: string; variant?: string }) {
  return <span className="rb-tag" data-size={size} data-variant={variant}>
    {icon ? glyph(icon, size === "lg" ? 14 : 12, 2.2) : null}{text}
  </span>;
}

type Pair = { left: string; right: string; rightVariant?: string };

/** Label and value pairs, like a receipt: a description list, read as label then value. */
export function ChatEntityList({ rows, header, footer, size = "default" }: { rows?: Pair[]; header?: Pair; footer?: Pair; size?: string }) {
  if (!rows?.length && !header && !footer) return null;
  const row = (pair: Pair, kind: string, key?: number) => <div key={key} className="rb-entity" data-kind={kind}>
    <dt>{pair.left}</dt><dd data-number={pair.rightVariant === "number" || undefined}>{pair.right}</dd>
  </div>;
  return <dl className="rb-entities" data-size={size}>
    {header && row(header, "header")}
    {rows?.map((pair, index) => row(pair, "row", index))}
    {footer && row(footer, "footer")}
  </dl>;
}

/* Card parts */

export function ChatText({ primary, secondary, size = "sm", bold, variant = "text" }: {
  primary: string; secondary?: string; size?: string; bold?: boolean; variant?: string;
}) {
  return <div className="rb-value" data-size={size} data-bold={bold || undefined} data-number={variant === "number" || undefined}>
    <strong>{primary}</strong>{secondary && <span>{secondary}</span>}
  </div>;
}

const tileSizes: Record<string, number> = { xs: 22, s: 28, m: 34, l: 40, xl: 48 };

export function ChatIconTile({ icon, variant = "neutral", size = "m" }: { icon: unknown; variant?: string; size?: string }) {
  const side = tileSizes[size] ?? 34;
  return <span className="rb-tile" data-variant={variant} style={{ "--tile": `${side}px` } as CSSProperties} aria-hidden="true">
    {glyph(icon, Math.round(side * 0.47))}
  </span>;
}

export function ChatIconText({ title, subtitle, icon, iconVariant, iconSize, layout = "horizontal" }: {
  title: string; subtitle?: string; icon?: unknown; iconVariant?: string; iconSize?: string; layout?: string;
}) {
  return <div className="rb-icon-text" data-layout={layout}>
    <ChatIconTile icon={icon} variant={iconVariant} size={iconSize} />
    <div><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</div>
  </div>;
}

type TrendValue = { direction?: string; value?: string | number };

/** "↑ 12%" on green, or "↓ 12%" on peach; read as "up 12 percent". */
export function ChatTrend({ trend }: { trend: TrendValue }) {
  if (trend.value === undefined || trend.value === null || trend.value === "") return null;
  const down = trend.direction === "down";
  const value = typeof trend.value === "number" ? `${trend.value}%` : trend.value;
  return <span className="rb-trend" data-direction={down ? "down" : "up"} aria-label={`${down ? "down" : "up"} ${value.replace("%", " percent")}`}>
    <span aria-hidden="true">{down ? "↓" : "↑"} {value}</span>
  </span>;
}

export function ChatMetric({ value, previousValue, trend, subtitle }: { value: string; previousValue?: string; trend?: TrendValue; subtitle?: string }) {
  return <div className="rb-metric">
    <div><strong>{value}</strong>{previousValue && <s>{previousValue}</s>}{trend && <ChatTrend trend={trend} />}</div>
    {subtitle && <span>{subtitle}</span>}
  </div>;
}

/* Content */

export function ChatInlineHeader({ heading, description }: { heading: string; description?: string }) {
  return <div className="rb-inline-header"><h4>{heading}</h4>{description && <p>{description}</p>}</div>;
}

export function ChatMarkdown({ text, variant = "clear" }: { text: string; variant?: string }) {
  return <div className="rb-md" data-variant={variant}><MarkdownContent className="doc-chat" text={text} /></div>;
}

/** The tone a callout is drawn in; OpenUI's "error" is the design's danger. */
export function calloutTone(variant?: string) {
  if (variant === "error") return "danger";
  return variant && ["neutral", "info", "success", "warning", "danger"].includes(variant) ? variant : "info";
}

const calloutIcons: Record<string, LucideIcon> = { neutral: BarChart3, info: BarChart3, success: Check, warning: CircleAlert, danger: X };

/** A tinted band with a white card: the tone's icon on its tile, the title and a sentence. */
export function ChatCallout({ variant, title, description }: { variant?: string; title: string; description: string }) {
  const tone = calloutTone(variant);
  return <div className="rb-callout" data-tone={tone}>
    <div className="rb-callout-card">
      <span className="rb-callout-tile" aria-hidden="true">{createElement(calloutIcons[tone], { size: 17, strokeWidth: 2.2 })}</span>
      <div>{title && <strong>{title}</strong>}{description && <MarkdownContent className="doc-chat" text={description} />}</div>
    </div>
  </div>;
}

/** A quiet note: a white card with the tone's mark in a soft circle. */
export function ChatTextCallout({ variant, title, description }: { variant?: string; title?: string; description?: string }) {
  if (!title && !description) return null;
  return <div className="rb-text-callout" data-tone={calloutTone(variant ?? "neutral")}>
    <span aria-hidden="true"><CircleAlert size={18} strokeWidth={2} /></span>
    <div>{title && <strong>{title}</strong>}{description && <MarkdownContent className="doc-chat" text={description} />}</div>
  </div>;
}

export function ChatSeparator({ orientation = "horizontal", decorative = true }: { orientation?: string; decorative?: boolean }) {
  return <div className="rb-separator" data-orientation={orientation}
    {...(decorative ? { "aria-hidden": true } : { role: "separator", "aria-orientation": orientation as "horizontal" | "vertical" })} />;
}

/* Layout */

const gaps: Record<string, number> = { none: 0, xs: 6, s: 10, m: 16, l: 24, xl: 32, "2xl": 48 };
const flex: Record<string, string> = { start: "flex-start", end: "flex-end", center: "center", stretch: "stretch", baseline: "baseline",
  between: "space-between", around: "space-around", evenly: "space-evenly" };

/** No surface of its own: direction, gap on the OMA scale, alignment and wrapping. */
export function ChatStack({ direction = "column", gap = "m", align = "stretch", justify = "start", wrap, children }: {
  direction?: string; gap?: string; align?: string; justify?: string; wrap?: boolean; children: ReactNode;
}) {
  // With wrap, space-between leaves a lone last row stretched apart, so it falls back to start.
  const main = wrap && justify === "between" ? "start" : justify;
  return <div className="rb-stack" style={{
    flexDirection: direction === "row" ? "row" : "column", gap: gaps[gap] ?? 16, alignItems: flex[align] ?? "stretch",
    justifyContent: flex[main] ?? "flex-start", flexWrap: wrap ? "wrap" : "nowrap",
  }}>{children}</div>;
}

/** Stacked rows that open in place; as many open at once as the person likes. */
export function ChatAccordion({ items }: { items: { trigger: string; content: ReactNode }[] }) {
  const id = useId();
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  return <div className="rb-accordion">
    {items.map(({ trigger, content }, index) => {
      const shown = open.has(index);
      return <div key={index} className="rb-accordion-item" data-open={shown || undefined}>
        <h4><button type="button" aria-expanded={shown} aria-controls={`${id}-${index}`} onClick={() => setOpen((now) => {
          const next = new Set(now);
          if (next.has(index)) next.delete(index); else next.add(index);
          return next;
        })}>
          <span>{trigger}</span><ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
        </button></h4>
        <div id={`${id}-${index}`} hidden={!shown}>{content}</div>
      </div>;
    })}
  </div>;
}

/** Slides that scroll sideways, with round buttons to page through. */
export function ChatCarousel({ slides, variant = "card" }: { slides: ReactNode[]; variant?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const page = (step: number) => {
    const node = track.current;
    if (node) node.scrollBy({ left: step * Math.max(160, node.clientWidth * 0.8), behavior: "smooth" });
  };
  if (!slides.length) return null;
  return <div className="rb-carousel" data-variant={variant}>
    <div ref={track} className="rb-carousel-track" tabIndex={0} role="group" aria-label="Slides">
      {slides.map((slide, index) => <div key={index} className="rb-carousel-slide">{slide}</div>)}
    </div>
    {slides.length > 1 && <div className="rb-carousel-pager">
      <button type="button" aria-label="Previous" onClick={() => page(-1)}><ChevronLeft size={15} strokeWidth={2} aria-hidden="true" /></button>
      <button type="button" aria-label="Next" onClick={() => page(1)}><ChevronRight size={15} strokeWidth={2} aria-hidden="true" /></button>
    </div>}
  </div>;
}
