/**
 * The pieces every loading state is drawn with: a bone (a shimmering shape in place of text, a picture or a button),
 * the busy region that names what is loading for screen readers, and the shapes of a section and of the chat while
 * they load. Pages compose them in `page-skeletons.tsx`; their layout is the design system's `skeletons.css`.
 */

import type { CSSProperties, ReactNode } from "react";

type Size = number | string;
const css = (value?: Size) => typeof value === "number" ? `${value}px` : value;

/** A shimmering shape: `w` wide, `h` high, rounded by `r`. Numbers are pixels; strings pass through, such as "60%". */
export function Bone({ w, h, r, className }: { w?: Size; h?: Size; r?: Size; className?: string }) {
  return <span aria-hidden="true" className={className ? `ds-bone ${className}` : "ds-bone"}
    style={{ "--w": css(w), "--h": css(h), "--r": css(r) } as CSSProperties} />;
}

/** A round bone, such as an avatar or a channel's mark. */
export function Dot({ size = 32 }: { size?: number }) {
  return <Bone w={size} h={size} r="50%" />;
}

/** Lines of text still loading: full width, then each a little shorter, the last one short like a paragraph's end. */
export function Lines({ count = 3, h = 12, last = "55%" }: { count?: number; h?: number; last?: Size }) {
  const widths = ["100%", "92%", "86%", "96%", "80%"];
  return <span className="sk-lines">
    {Array.from({ length: count }, (_, index) => <Bone key={index} h={h} w={index === count - 1 && count > 1 ? last : widths[index % widths.length]} />)}
  </span>;
}

/**
 * The region that is loading: says so once for screen readers (`label`), and marks itself busy. Its bones are hidden
 * from them, so a page's real heading beside it is read as usual.
 */
export function Busy({ label, className, children, style, as: Tag = "div" }: {
  label: string; className?: string; children: ReactNode; style?: CSSProperties;
  /** `span` where only phrasing content may go, such as inside a paragraph or a label. */
  as?: "div" | "span";
}) {
  return <Tag className={className ? `sk ${className}` : "sk"} role="status" aria-busy="true" style={style}>
    <span className="sr-only">{label}</span>
    {children}
  </Tag>;
}

export type SectionShape = "rows" | "lines" | "cards" | "fields" | "tiles";

/** One row of a list: a mark, two lines of text, and a button-sized pill at the end. */
function Row({ index }: { index: number }) {
  return <span className="sk-row-item">
    <Bone w={36} h={36} r={10} />
    <span className="sk-grow sk-lines"><Bone w={["46%", "58%", "38%", "52%"][index % 4]} h={13} /><Bone w={["72%", "64%", "80%", "60%"][index % 4]} h={10} /></span>
    <Bone w={72} h={28} r={999} />
  </span>;
}

/** A form field: its label, then the box to type in. */
function Field({ index }: { index: number }) {
  return <span className="sk-field"><Bone w={[110, 150, 90][index % 3]} h={11} /><Bone h={40} r={10} /></span>;
}

/** A card in a grid: a picture, its title and a line under it. */
function Tile({ index }: { index: number }) {
  return <span className="sk-tile"><Bone h={[120, 96, 132][index % 3]} r={10} /><Bone w="62%" h={13} /><Bone w="40%" h={10} /></span>;
}

/**
 * A section of a page while its own data loads, in the shape it will take: `rows` for a list, `lines` for prose,
 * `fields` for a form, `cards` for white cards of text, `tiles` for a grid of pictures. `bare` drops the white card round rows, fields and lines (cards and tiles have none).
 */
export function SectionSkeleton({ label, shape = "rows", count = 3, bare, className }: {
  label: string; shape?: SectionShape; count?: number; bare?: boolean; className?: string;
}) {
  const items = Array.from({ length: count }, (_, index) => index);
  const body = shape === "rows" ? <span className="sk-rows">{items.map((index) => <Row key={index} index={index} />)}</span>
    : shape === "fields" ? <span className="sk-fields">{items.map((index) => <Field key={index} index={index} />)}</span>
      : shape === "tiles" ? <span className="sk-tiles">{items.map((index) => <Tile key={index} index={index} />)}</span>
        : shape === "cards" ? <span className="sk-cards">{items.map((index) => <span key={index} className="sk-card">
          <Bone w="44%" h={15} /><Lines count={2 + (index % 2)} />
        </span>)}</span>
          : <Lines count={count} />;
  // A span, so a section can stand in wherever its content would, even inside a paragraph.
  return <Busy as="span" label={label} className={[bare || shape === "cards" || shape === "tiles" ? "sk-section-bare" : "sk-section", className].filter(Boolean).join(" ")}>
    {body}
  </Busy>;
}

/** A results dashboard while it loads or is first designed: its figures across the top, a chart, then two cards. */
export function DashboardSkeleton({ label }: { label: string }) {
  return <Busy label={label} className="sk-dashboard">
    <span className="sk-stats">{[0, 1, 2, 3].map((index) => <span key={index} className="sk-card">
      <Bone w="50%" h={11} /><Bone w={72} h={28} r={8} /><Bone w="64%" h={10} />
    </span>)}</span>
    <span className="sk-card"><span className="sk-inline sk-between"><Bone w={160} h={16} /><Bone w={110} h={28} r={999} /></span>
      <span className="sk-chart">{[38, 54, 46, 70, 62, 84, 58, 76, 66, 90, 72, 80].map((height, index) => <Bone key={index} h={`${height}%`} r={6} />)}</span>
    </span>
    <span className="sk-cards sk-two">
      <span className="sk-card"><Bone w="40%" h={15} /><Lines count={3} /></span>
      <span className="sk-card"><Bone w="48%" h={15} /><Lines count={3} /></span>
    </span>
  </Busy>;
}

/** The chat while its conversation loads: its heading, a few messages either side, and the box to type in. */
export function ChatSkeleton({ label = "Loading chat…" }: { label?: string }) {
  return <Busy label={label} className="sk-chat">
    <span className="sk-chat-head">
      <Dot size={32} />
      <span className="sk-grow sk-lines"><Bone w={120} h={13} /><Bone w={72} h={10} /></span>
      <Bone w={28} h={28} r={8} /><Bone w={28} h={28} r={8} />
    </span>
    <span className="sk-chat-thread">
      <span className="sk-chat-message"><Bone w={56} h={10} /><Lines count={3} /></span>
      <span className="sk-chat-message" data-from="you"><Bone w="62%" h={40} r={16} /></span>
      <span className="sk-chat-message"><Bone w={56} h={10} /><Lines count={2} last="40%" /></span>
    </span>
    <Bone className="sk-chat-composer" h={56} r={18} />
  </Busy>;
}
