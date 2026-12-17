/**
 * An article written as HTML, as WordPress, Ghost or Webflow store one, drawn as formatted prose. Only known tags and
 * attributes are drawn, as React elements: scripts, styles, frames, forms and event handlers never reach the page, a
 * link opens in a new tab only when it is an http(s) address, and the rest of the markup keeps just its words.
 */

import { createElement, type ReactNode } from "react";

import { decodeEntities } from "@/lib/email-html";
import { safeLink } from "@/lib/workspace-document";

type Element = { tag: string; attrs: Record<string, string>; children: Node[] };
type Node = string | Element;

const maxDepth = 48;
const shown = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "a", "strong", "b", "em", "i", "u", "s", "del", "ins", "mark",
  "small", "sub", "sup", "code", "pre", "kbd", "blockquote", "q", "cite", "ul", "ol", "li", "dl", "dt", "dd", "br", "hr", "img",
  "figure", "figcaption", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "div"]);
/** Layout containers keep their content apart as a block, without their own markup. */
const boxes = new Set(["section", "article", "header", "footer", "main", "aside", "nav", "center", "details", "summary", "address"]);
/** Dropped with everything inside them. */
const hidden = new Set(["script", "style", "noscript", "template", "iframe", "object", "embed", "svg", "math", "head", "title",
  "form", "select", "textarea", "button", "canvas", "audio", "video", "picture", "frameset", "frame", "applet", "dialog"]);
const empty = new Set(["br", "hr", "img", "wbr", "input", "meta", "link", "source", "col", "area", "base", "param", "track", "embed"]);
/** Where text between tags is only layout whitespace, which these elements can't hold. */
const structural = new Set(["ul", "ol", "dl", "table", "thead", "tbody", "tfoot", "tr"]);
const blockStarts = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "dl", "div", "table", "blockquote", "pre", "figure",
  "hr", ...boxes]);

const token = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
const attribute = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function attributes(source: string) {
  const found: Record<string, string> = {};
  for (const [, name, double, single, bare] of source.matchAll(attribute)) {
    found[name.toLowerCase()] = decodeEntities(double ?? single ?? bare ?? "");
  }
  return found;
}

/** The markup as a tree, forgiving the way a browser is: unclosed tags close at the end, stray closing tags are skipped. */
function parse(html: string) {
  const root: Element = { tag: "", attrs: {}, children: [] };
  const open: Element[] = [root];
  const top = () => open[open.length - 1];
  const close = (tag: string) => {
    const at = open.findLastIndex((element) => element.tag === tag);
    if (at > 0) open.length = at;
  };
  // Raw-text elements may hold a "<" that isn't a tag, so they go before the markup is read.
  const source = html.replace(/<(script|style|textarea|title|noscript|template|iframe|svg|math)\b[\s\S]*?<\/\1\s*>/gi, "");
  let last = 0;
  for (const match of source.matchAll(token)) {
    if (match.index > last) top().children.push(decodeEntities(source.slice(last, match.index)));
    last = match.index + match[0].length;
    const [, closing, name] = match;
    if (!name) continue;
    const tag = name.toLowerCase();
    if (closing) {
      close(tag);
      continue;
    }
    // A new block ends an open paragraph, and a new item ends the one before it, as in a browser.
    if (blockStarts.has(tag) && open.some((element) => element.tag === "p")) close("p");
    if (tag === "li") {
      const list = open.findLastIndex((element) => element.tag === "ul" || element.tag === "ol");
      if (open.findLastIndex((element) => element.tag === "li") > list) close("li");
    }
    const element: Element = { tag, attrs: attributes(match[3]), children: [] };
    top().children.push(element);
    if (!empty.has(tag)) open.push(element);
  }
  if (last < source.length) top().children.push(decodeEntities(source.slice(last)));
  return root.children;
}

function draw(nodes: Node[], parent: string, depth: number): ReactNode[] {
  return nodes.map((node, index) => {
    if (typeof node === "string") return structural.has(parent) && !node.trim() ? null : node;
    const { tag, attrs, children } = node;
    if (hidden.has(tag)) return null;
    const inner = () => draw(children, tag, depth + 1);
    if (depth > maxDepth || (!shown.has(tag) && !boxes.has(tag))) return createElement("span", { key: index }, inner());
    if (boxes.has(tag)) return createElement("div", { key: index }, inner());
    if (tag === "a") {
      const href = attrs.href ? safeLink(attrs.href) : undefined;
      return href ? createElement("a", { key: index, href, title: attrs.title || undefined, target: "_blank", rel: "noopener noreferrer nofollow" }, inner())
        : createElement("span", { key: index }, inner());
    }
    if (tag === "img") {
      const src = attrs.src ? safeLink(attrs.src) : undefined;
      return src ? createElement("img", { key: index, src, alt: attrs.alt ?? "", loading: "lazy", referrerPolicy: "no-referrer" }) : null;
    }
    if (tag === "br" || tag === "hr") return createElement(tag, { key: index });
    const props: Record<string, unknown> = { key: index };
    if (tag === "ol" && /^\d{1,6}$/.test(attrs.start ?? "")) props.start = Number(attrs.start);
    if (tag === "td" || tag === "th") {
      if (/^\d{1,3}$/.test(attrs.colspan ?? "")) props.colSpan = Number(attrs.colspan);
      if (/^\d{1,3}$/.test(attrs.rowspan ?? "")) props.rowSpan = Number(attrs.rowspan);
    }
    // A table's rows sit in a body, as React and the browser both expect.
    if (tag === "table" && children.some((child) => typeof child !== "string" && child.tag === "tr")) {
      return createElement("table", props, createElement("tbody", null, inner()));
    }
    return createElement(tag, props, inner());
  });
}

export function HtmlArticle({ html, className }: { html: string; className?: string }) {
  return <div className={"doc-prose np-html" + (className ? " " + className : "")}>{draw(parse(html), "", 0)}</div>;
}
