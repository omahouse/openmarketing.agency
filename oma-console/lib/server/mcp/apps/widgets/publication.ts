/**
 * Publication preview and approval: `read_publication`, `read_reply_publication` (one publication) and
 * `list_approvals` (the queue), drawn as Console's Approvals draws them: the board's post cards (components/post-shell.tsx,
 * post-card.css), each post the way its platform shows it (components/native-preview.tsx), a draft's review as the chat
 * opens it (approvals/draft-review.tsx in `.ap-d.rb-review`), and what waits on the owner as the Needs you blockers
 * (approvals/blockers.tsx). The owner approves, edits and approves, skips or reschedules a draft through the same write
 * tools an MCP client calls, so scopes and revision checks still apply. Blocked tasks in the queue can be answered with
 * one of their offered options or the owner's own instructions.
 */

import {
  filmChange, filmConnect, filmNo, filmQuestion, filmSaveYes, filmWhen, filmYes,
} from "../../../../launch-film";
import { filmReasons, skipReasonKeys } from "../../../../skip-reasons";
import type { WidgetSource } from "./types";

const skipLabels: Record<(typeof skipReasonKeys)[number], string> = {
  off_brand: "Off-brand", weak_facts: "Wrong or weak facts", weak_media: "The picture or video is weak",
  wrong_place: "Not for this network", bad_timing: "Bad timing", too_salesy: "Too salesy", other: "Other",
};
const skipChoices = JSON.stringify(skipReasonKeys.map((key) => ({ key, label: skipLabels[key] })));
/** What the launch film's draft asks, in the Console's own words. */
const film = JSON.stringify({ question: filmQuestion, connect: filmConnect, yes: filmYes, saveYes: filmSaveYes, no: filmNo,
  when: filmWhen, change: filmChange, reasons: filmReasons });

/** Lucide icon nodes (lucide-react, ISC) and OMA's railApprovals icon (components/oma-icons.tsx), drawn with O.svg. */
const iconData: Record<string, unknown> = {
  "check": [["path",{"d":"M20 6 9 17l-5-5"}]],
  "pencil": [["path",{"d":"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"}],["path",{"d":"m15 5 4 4"}]],
  "ban": [["circle",{"cx":"12","cy":"12","r":"10"}],["path",{"d":"M4.929 4.929 19.07 19.071"}]],
  "arrowUp": [["path",{"d":"m5 12 7-7 7 7"}],["path",{"d":"M12 19V5"}]],
  "arrowRight": [["path",{"d":"M5 12h14"}],["path",{"d":"m12 5 7 7-7 7"}]],
  "keyRound": [["path",{"d":"M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"}],["circle",{"cx":"16.5","cy":"7.5","r":".5","fill":"currentColor"}]],
  "upload": [["path",{"d":"M12 3v12"}],["path",{"d":"m17 8-5-5-5 5"}],["path",{"d":"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"}]],
  "plug": [["path",{"d":"M12 22v-5"}],["path",{"d":"M15 8V2"}],["path",{"d":"M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z"}],["path",{"d":"M9 8V2"}]],
  "coins": [["path",{"d":"M13.744 17.736a6 6 0 1 1-7.48-7.48"}],["path",{"d":"M15 6h1v4"}],["path",{"d":"m6.134 14.768.866-.5 2 3.464"}],["circle",{"cx":"16","cy":"8","r":"6"}]],
  "calendarClock": [["path",{"d":"M16 14v2.2l1.6 1"}],["path",{"d":"M16 2v3"}],["path",{"d":"M21 7.338V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h2.338"}],["path",{"d":"M3 9h5.859"}],["path",{"d":"M8 2v3"}],["circle",{"cx":"16","cy":"16","r":"6"}]],
  "skipForward": [["path",{"d":"M21 4v16"}],["path",{"d":"M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z"}]],
  "x": [["path",{"d":"M18 6 6 18"}],["path",{"d":"m6 6 12 12"}]],
  "circleAlert": [["circle",{"cx":"12","cy":"12","r":"10"}],["line",{"x1":"12","x2":"12","y1":"8","y2":"12"}],["line",{"x1":"12","x2":"12.01","y1":"16","y2":"16"}]],
  "chevronDown": [["path",{"d":"m6 9 6 6 6-6"}]],
  "clock": [["circle",{"cx":"12","cy":"12","r":"10"}],["path",{"d":"M12 6v6l4 2"}]],
  "badgeCheck": [["path",{"d":"M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"}],["path",{"d":"m16 9-5.5 5.5L8 12"}]],
  "rotateCcw": [["path",{"d":"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"}],["path",{"d":"M3 3v5h5"}]],
  "arrowUpRight": [["path",{"d":"M7 7h10v10"}],["path",{"d":"M7 17 17 7"}]],
  "earth": [["path",{"d":"M21.54 15H17a2 2 0 0 0-2 2v4.54"}],["path",{"d":"M7 3.34V5a3 3 0 0 0 3 3a2 2 0 0 1 2 2c0 1.1.9 2 2 2a2 2 0 0 0 2-2c0-1.1.9-2 2-2h3.17"}],["path",{"d":"M11 21.95V18a2 2 0 0 0-2-2a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05"}],["circle",{"cx":"12","cy":"12","r":"10"}]],
  "more": [["circle",{"cx":"12","cy":"12","r":"1"}],["circle",{"cx":"19","cy":"12","r":"1"}],["circle",{"cx":"5","cy":"12","r":"1"}]],
  "thumbsUp": [["path",{"d":"M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"}],["path",{"d":"M7 10v12"}]],
  "messageCircle": [["path",{"d":"M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"}]],
  "repeat2": [["path",{"d":"m2 9 3-3 3 3"}],["path",{"d":"M13 18H7a2 2 0 0 1-2-2V6"}],["path",{"d":"m22 15-3 3-3-3"}],["path",{"d":"M11 6h6a2 2 0 0 1 2 2v10"}]],
  "send": [["path",{"d":"M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"}],["path",{"d":"m21.854 2.147-10.94 10.939"}]],
  "heart": [["path",{"d":"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"}]],
  "barChart2": [["path",{"d":"M5 21v-6"}],["path",{"d":"M12 21V3"}],["path",{"d":"M19 21V9"}]],
  "bookmark": [["path",{"d":"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"}]],
  "share": [["path",{"d":"M12 2v13"}],["path",{"d":"m16 6-4-4-4 4"}],["path",{"d":"M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"}]],
  "image": [["rect",{"width":"18","height":"18","x":"3","y":"3","rx":"2","ry":"2"}],["circle",{"cx":"9","cy":"9","r":"2"}],["path",{"d":"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"}]],
  "play": [["path",{"d":"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"}]],
  "circleCheck": [["circle",{"cx":"12","cy":"12","r":"10"}],["path",{"d":"m16 9-5.5 5.5L8 12"}]],
  "sparkles": [["path",{"d":"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"}],["path",{"d":"M20 2v4"}],["path",{"d":"M22 4h-4"}],["circle",{"cx":"4","cy":"20","r":"2"}]],
  "globe": [["circle",{"cx":"12","cy":"12","r":"10"}],["path",{"d":"M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"}],["path",{"d":"M2 12h20"}]],
  "railApprovals": {"vb":"0 0 22 22","els":[["path",{"d":"M19.2513 11V11.4583C19.2513 15.5634 19.2513 17.616 17.9761 18.8914C16.7007 20.1667 14.6481 20.1667 10.543 20.1667C6.43786 20.1667 4.38529 20.1667 3.10998 18.8914C1.83468 17.616 1.83468 15.5634 1.83468 11.4583C1.83468 7.35319 1.83468 5.30062 3.10998 4.0253C4.38529 2.75 6.43786 2.75 10.543 2.75H11.0013","stroke-width":"1.375","stroke-linecap":"round","stroke-linejoin":"round","stroke":"currentColor","fill":"none"}],["path",{"d":"M20.1667 5.04167C20.1667 6.81358 18.7302 8.25 16.9583 8.25C15.1864 8.25 13.75 6.81358 13.75 5.04167C13.75 3.26975 15.1864 1.83333 16.9583 1.83333C18.7302 1.83333 20.1667 3.26975 20.1667 5.04167Z","fill":"#E31D1C","stroke-width":"1.22222","stroke":"#E31D1C"}],["path",{"d":"M19.2513 12.8333H14.7361C13.9642 12.8333 13.3577 13.4783 13.0176 14.1599C12.648 14.9005 11.9078 15.5833 10.543 15.5833C9.17818 15.5833 8.43809 14.9005 8.0685 14.1599C7.72831 13.4783 7.1218 12.8333 6.34986 12.8333H1.83468","stroke-width":"1.375","stroke-linejoin":"round","stroke":"currentColor","fill":"none"}]]},
};

/**
 * Console's own rules for these screens, with the design tokens written out (the Console's variables don't exist in the
 * widget's frame): approvals.css (the board, and the compact review the chat and drawer use), components/post-card.css,
 * components/native-preview.css, and the design system's inputs, toggles, cushions and dialog (surfaces.css,
 * primitives.css). Everything is under `.omaw`, so it wins over the runtime's base button and input styles.
 */
const widgetCss = `
.omaw { color: #14232e; font-family: var(--font-sans, Figtree, system-ui, sans-serif); line-height: normal; }
.omaw button { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; color: inherit; font: inherit; line-height: normal; cursor: pointer; }
.omaw button:disabled { cursor: default; }
.omaw input, .omaw textarea, .omaw select { max-width: 100%; }
.omaw p { margin: 0; }
.omaw [hidden] { display: none !important; }

/* The board (approvals.css). */
.omaw.apx-page { display: flex; flex-direction: column; width: 100%; container-type: inline-size; }
.omaw .apx-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.omaw .apx-title { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.omaw .apx-title h1 { display: flex; align-items: center; gap: 8px; margin: 0; color: #1f1f1f; font-size: 22px; font-weight: 500; letter-spacing: -0.015em; line-height: normal; }
.omaw .apx-title h1 svg { width: 22px; height: 22px; }
.omaw .apx-title p { margin: 0; color: #6e6e74; font-size: 16px; font-weight: 400; line-height: 20px; }
.omaw.apx-page > .ds-problem { margin: 16px 0 0; }
.omaw .apx-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 22px; }
.omaw .apx-tabs { display: flex; }
.omaw .apx-tabs button { height: 40px; padding: 0 12px; border-bottom: 2px solid transparent; color: #6e6e74; font-size: 14px; font-weight: 500; }
.omaw .apx-tabs button[aria-selected="true"] { border-bottom-color: #276392; color: #18181b; }
.omaw .apx-tabs button[data-empty]:not([aria-selected="true"]) { color: #75757b; }
.omaw .apx-tabs button:hover:not(:disabled) { background: none; color: #18181b; }
.omaw .apx-tabs button:focus-visible { outline: 2px solid #276392; outline-offset: -2px; border-radius: 6px; }
.omaw .apx-grid { display: flex; flex-direction: column; gap: 17px; margin-top: 17px; }
.omaw .apx-none { margin: 24px 0; color: #6e6e74; font-size: 14px; }
.omaw .apx-hint { margin: 12px 0 0; color: #6b7680; font-size: 12.5px; }
.omaw .cu-sea { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 180px; margin-top: 20px; padding: 24px;
  border: 1px solid #ece9e4; border-radius: 14px; background: linear-gradient(180deg, #f4fbfd 0%, #d3ebf3 100%); text-align: center; }
.omaw .cu-sea strong { color: #14232e; font-size: 17px; font-weight: 600; }
.omaw .cu-sea span { max-width: 460px; color: #46606a; font-size: 13px; line-height: 1.45; }

/* The post card (components/post-card.css). */
.omaw .apx-card { position: relative; box-sizing: border-box; display: flex; flex-direction: column; gap: 10px; padding: 12px; overflow: hidden;
  border: 1px solid #e3e2de; border-radius: 14px; background: #fff; cursor: pointer; transition: box-shadow 0.2s ease; }
.omaw .apx-card:hover { box-shadow: 0 6px 14px -4px #1b1b2229, 0 1px 2px #1b1b220f; }
.omaw .apx-card:focus-visible { outline: 2px solid #276392; outline-offset: 2px; }
.omaw .apx-card[data-state="blocked"] { border-style: dashed; border-color: #e7a3ab; }
.omaw .apx-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.omaw .apx-meta > svg, .omaw .apx-meta > img { flex: none; }
.omaw .apx-meta strong { flex: none; color: #14232e; font-size: 12px; font-weight: 600; }
.omaw .apx-dot { flex: none; width: 6px; height: 6px; border-radius: 999px; background: #aea28c; }
.omaw .apx-dot[data-tint="mint"] { background: #7dbe8e; } .omaw .apx-dot[data-tint="sky"] { background: #7fc4d4; }
.omaw .apx-dot[data-tint="lemon"] { background: #e2bb4f; } .omaw .apx-dot[data-tint="peach"] { background: #e99b7c; }
.omaw .apx-dot[data-tint="lilac"] { background: #9a8ad8; } .omaw .apx-dot[data-tint="coral"] { background: #e48877; }
.omaw .apx-dot[data-tint="pink"] { background: #d98aa1; } .omaw .apx-dot[data-tint="beige"] { background: #aea28c; }
.omaw .apx-where { flex: 1 0 40px; min-width: 0; overflow: hidden; color: #6b7680; font-size: 11px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.omaw .apx-status { display: inline-flex; flex: none; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px; background: #e6efff; color: #1d4ed8; font-size: 10px; font-weight: 600; }
.omaw .apx-status i { width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
.omaw .apx-status[data-state="blocked"] { background: #fde4e4; color: #c4272d; }
.omaw .apx-status[data-state="ready"] { background: #e3f4e8; color: #2d6e41; }
.omaw .apx-status[data-state="linked"] { background: #f0efeb; color: #6e6e73; }
.omaw .apx-rule { height: 1px; background: #eff3f4; }
.omaw .apx-preview { overflow: hidden; border-radius: 10px; background: #fff; container-type: inline-size; }
.omaw .apx-preview > .np { border-radius: 0; box-shadow: none; font-size: 14px; }
.omaw .apx-preview .np-mb-row { grid-template-columns: 36px minmax(0, 1fr); gap: 10px; padding: 0 0 10px; }
.omaw .apx-preview .np-mb-row:first-child { padding-top: 4px; }
.omaw .apx-preview .np-mb-media { margin-right: 1px; }
.omaw .apx-preview .np-mb-rail .np-face { width: 36px !important; height: 36px !important; font-size: 16px !important; }
.omaw .apx-preview .np-mb-text { font-size: 14px; line-height: 19px; }
.omaw .apx-preview .np-mb-who { font-size: 13px; }
.omaw .apx-preview .np-fd-head { padding: 4px 0 6px; }
.omaw .apx-preview .np-fd-title { padding: 0 0 6px; }
.omaw .apx-preview .np-fd-text { padding: 2px 0 10px; }
.omaw .apx-preview .np-fd-comments { padding: 8px 0 4px; }
.omaw .apx-preview .np-fields { padding: 0 0 10px; }
.omaw .apx-preview .np-generic > .np-fd-post { padding-bottom: 0; }
.omaw .apx-preview .np-fd-acts { margin: 0; }
.omaw .apx-preview .np-fd-acts .np-act { padding: 8px 4px; white-space: nowrap; }
.omaw .apx-note { display: flex; align-items: flex-start; gap: 6px; margin: 0; padding: 8px 10px; border-radius: 8px; background: #f7f5f1; color: #56656b; font-size: 12px; line-height: 16px; }
.omaw .apx-note > svg { flex: none; margin-top: 1px; }
.omaw .apx-note[data-tone="red"] { background: #fdeeee; color: #c4272d; }
.omaw .apx-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; color: #6b7680; }
.omaw .apx-foot > svg { flex: none; }
.omaw .apx-foot > span:not(.apx-buttons) { flex: 1 0 0; min-width: 0; overflow: hidden; font-size: 11px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.omaw .apx-foot > [data-late] { color: #c4272d; }
.omaw .apx-buttons { display: inline-flex; flex: 0 1 auto; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 6px; max-width: 100%; margin-left: auto; }
.omaw .apx-soft, .omaw .apx-ink { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 6px 12px; border-radius: 999px;
  font-size: 12px; font-weight: 600; line-height: normal; white-space: nowrap; }
.omaw .apx-soft { background: #f7f5f1; color: #14232e; }
.omaw .apx-soft:hover:not(:disabled) { background: #efece6; color: #14232e; }
.omaw .apx-ink { background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); color: #fff; }
.omaw .apx-ink:hover:not(:disabled) { background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); color: #fff; filter: brightness(1.15); }
.omaw :is(.apx-soft, .apx-ink):disabled { cursor: default; opacity: 0.55; filter: none; }
.omaw .apx-said { color: #2e7a4d; font-size: 12px; font-weight: 600; }
.omaw .apx-card > .ds-problem { font-size: 12px; }

/* A review and a blocker, as the chat opens them (approvals.css .ap-d and the .rb-review overrides, reply-blocks.css). On its
   own a review is the whole white page, so it has no frame; in the queue it is one card among the others. */
.omaw .ap-d { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.omaw .apx-grid > .ap-d { padding: 16px; border: 1px solid #e3e2de; border-radius: 14px; background: #fff; }
.omaw .ap-dh { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.omaw .ap-dh > strong { color: #14232e; font-size: 14px; font-weight: 600; }
.omaw .ap-dh > .k { color: #6e6e73; font-size: 12.5px; font-weight: 500; }
.omaw .ap-dh > .cp { display: inline-flex; align-items: center; height: auto; padding: 4px 8px; border-radius: 8px; background: #f0efeb; color: #45515c; font-size: 11px; font-weight: 600; }
.omaw .ap-alert { flex: none; color: #c8323a; }
.omaw .apx-close { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; margin-left: auto; border-radius: 8px; color: #6b7680; font-size: 24px; line-height: 1; }
.omaw .apx-close:hover:not(:disabled) { background: #f7f5f1; color: #14232e; }
.omaw .ap-note, .omaw .ap-standing { margin: 0; color: #3e4d53; font-size: 13px; line-height: 1.5; }
.omaw .ap-standing { padding: 10px 14px; border-radius: 12px; background: #f6f5f2; font-weight: 600; }
.omaw .ap-note[data-tone="late"] { padding: 10px 14px; border-radius: 12px; background: #fff6d8; color: #5a4508; font-weight: 600; }
.omaw .ap-note.ap-busy { color: #56656b; }
.omaw .ap-standing a, .omaw .ap-open { display: inline-flex; align-items: center; gap: 3px; color: #0a6e7e; font-weight: 600; text-decoration: none; }
.omaw .ap-open { align-self: flex-start; font-size: 13px; }
.omaw .ap-open:hover:not(:disabled) { background: none; text-decoration: underline; }
.omaw .ap-hint { display: inline-flex; align-items: center; gap: 6px; margin: 0; color: #3e4d53; font-size: 12px; font-weight: 700; }
.omaw .nchecks { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.omaw .nck { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 11px; border-radius: 999px; background: #e7f7ec; color: #1f6b45; font-size: 12px; font-weight: 600; }
.omaw .nck[data-bad] { background: #fdecec; color: #a3262d; }
.omaw .why { margin: 0; padding: 12px 14px; border-radius: 12px; background: #f6f5f2; color: #3e4d53; font-size: 13.5px; line-height: 1.5; }
.omaw .ap-account { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin: 0; color: #3e4d53; font-size: 13px; }
.omaw .ap-account label { color: #0a2530; font-weight: 600; }
.omaw .ap-account .ds-input { width: auto; height: 38px; }
.omaw .ap-account span { flex-basis: 100%; }
.omaw .ap-acts { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 2px; }
.omaw .ap-acts:has(> .q-closes) { justify-content: flex-start; }
.omaw .ap-acts > .qb:first-child, .omaw .ap-acts > .qb[hidden] + .qb { margin-right: auto; }
.omaw .qb { display: inline-flex; align-items: center; gap: 6px; color: #3e4d53; font-size: 13px; font-weight: 600; }
.omaw .qb:hover:not(:disabled) { background: none; color: #0a2530; text-decoration: underline; }
.omaw .qb:disabled { opacity: 0.5; text-decoration: none; }
.omaw .qb.ap-reject:hover:not(:disabled) { color: #c8323a; }
.omaw .cb { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border: 1px solid #e3e2de;
  border-radius: 11px; background: #fff; color: #1a1a1a; font-size: 13px; font-weight: 600; line-height: 18px; white-space: nowrap; box-shadow: none;
  transition: background-color 0.15s ease, filter 0.15s ease; }
.omaw .cb svg { width: 14px; height: 14px; }
.omaw .cb:hover:not(:disabled) { background: #f6f5f2; }
.omaw .cb.pri { border: 0; padding: 9px 15px; background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); color: #fff; box-shadow: 0 3px 8px #1f334038; }
.omaw .cb.pri:hover:not(:disabled) { background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); filter: brightness(1.15); }
.omaw .cb.sm { padding: 6px 12px; }
.omaw .cb:disabled { opacity: 0.55; }
.omaw .q-cush:active:not(:disabled) { filter: brightness(0.96); }
.omaw .ap-time { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; color: #56656b; font-size: 13px; }
.omaw .ap-time form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.omaw .ap-time label { color: #0a2530; font-weight: 600; }
.omaw .ap-time .ds-input { width: auto; height: 36px; }
.omaw .ap-time .qb.ap-reject { margin-left: auto; }
@media (max-width: 440px) { .omaw .ap-time form .ds-input { flex: 1 1 100%; } }
.omaw .ds-problem { margin: 0; color: #a33a1a; font-size: 13.5px; font-weight: 700; line-height: 1.45; }
.omaw .flash { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 14px; background: linear-gradient(180deg, #e7f7ec 0%, #d6f1e0 100%);
  color: #245a40; font-size: 14px; font-weight: 700; }
.omaw .flash svg { flex: none; color: #2e9e62; }

/* What waits on the owner (blockers.tsx). */
.omaw .q-h { margin: 0; color: #1a1a1a; font-size: 19px; font-weight: 600; letter-spacing: 0; line-height: 1.25; }
.omaw .ap-waiting { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid #e5484d4d; border-radius: 12px; background: #fdeeee; }
.omaw .ap-waiting > b { color: #c4272d; font-size: 10px; font-weight: 700; letter-spacing: 0.02em; line-height: normal; }
.omaw .ap-waiting .q-p { display: flex; flex-direction: column; gap: 8px; margin: 0; color: #3d3d42; font-size: 13.5px; line-height: 1.55; }
.omaw .ap-waiting .q-details { display: flex; flex-direction: column; gap: 6px; margin: 0; color: #5a5a5f; font-size: 12.5px; line-height: 1.55; }
.omaw .ap-waiting p { white-space: pre-line; overflow-wrap: anywhere; }
.omaw .q-closes { color: #56656b; font-size: 12.5px; font-weight: 500; }
.omaw .q-c { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.omaw .q-o { display: flex; flex-direction: row; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid #e3e2de; border-radius: 12px; background: #fff;
  color: inherit; text-align: left; box-shadow: none; }
.omaw .q-o:hover:not(:disabled) { border-color: #c9c6bf; background: #f6f5f2; box-shadow: none; }
.omaw .q-o:disabled { opacity: 0.6; }
.omaw .q-o .qi { display: flex; flex: none; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; color: #0a2530; }
.omaw .q-o .qi svg { width: 17px; height: 17px; }
.omaw .q-o .qi[data-tone="lemon"] { background: linear-gradient(180deg, #fff0bf 0%, #ffe18e 55%); }
.omaw .q-o .qi[data-tone="mint"] { background: linear-gradient(180deg, #d3f3df 0%, #aee6c4 55%); }
.omaw .q-o .qi[data-tone="sand"] { background: linear-gradient(180deg, #f4f2ee 0%, #e8e4dd 55%); }
.omaw .q-o strong { flex: 1; min-width: 0; color: #1a1a1a; font-size: 14px; font-weight: 600; }
.omaw .q-o em { flex: none; margin: 0; color: #6e6e73; font-size: 12px; font-style: normal; font-weight: 500; }
.omaw .askb { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border: 1px solid #e3e2de; border-radius: 12px; background: #fff; box-shadow: inset 0 1px 2px #8c85781a; }
.omaw .askb:focus-within { border-color: #c9c6bf; }
.omaw .askb input { flex: 1; min-width: 0; height: 28px; padding: 0; border: 0; border-radius: 0; outline: none; background: transparent; color: #1a1a1a; font: inherit; font-size: 14px; }
.omaw .askb input::placeholder { color: #6e6e73; }
.omaw .askb .ap-send { flex: none; width: 28px; min-width: 0; height: 28px; padding: 0; border: 0; border-radius: 8px; }
.omaw .ap-send svg { width: 14px; height: 14px; }
.omaw .tech summary { display: inline-flex; align-items: center; gap: 6px; color: #6e6e73; font-size: 12.5px; font-weight: 600; list-style: none; cursor: pointer; }
.omaw .tech summary::-webkit-details-marker { display: none; }
.omaw .tech[open] summary svg { transform: rotate(180deg); }
.omaw .tech pre { margin: 10px 0 0; padding: 12px 14px; border-radius: 12px; background: #f6f5f2; color: #3e4d53;
  font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }

/* Skip (components/skip-draft.tsx): the dialog's body, in place under the review. */
.omaw .ap-skip { display: flex; flex-direction: column; gap: 14px; padding: 16px; border: 1px solid #e3e2de; border-radius: 14px; background: #fff; color: #0a2530; }
.omaw .ds-dialog-head { display: flex; align-items: center; gap: 12px; }
.omaw .ds-dialog-head h2 { flex: 1; margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
.omaw .ds-dialog-sub { margin: -6px 0 0; color: #56656b; font-size: 14px; line-height: 1.45; }
.omaw .ds-group { display: flex; flex-direction: column; gap: 12px; }
.omaw .ds-toggles { display: flex; flex-wrap: wrap; gap: 8px; }
.omaw .ds-toggle { height: 34px; padding: 0 14px; border-radius: 999px; background: #fff; box-shadow: 0 0 0 1px rgba(10, 37, 48, 0.1), 0 3px 6px -4px rgba(10, 37, 48, 0.28);
  color: #3e4d53; font-size: 13.5px; font-weight: 700; }
.omaw .ds-toggle:hover:not(:disabled) { background: #fff; color: #0a2530; }
.omaw .ds-toggle[aria-pressed="true"] { box-shadow: 0 0 0 2px #0a6e7e, 0 6px 12px -8px rgba(10, 110, 126, 0.5); color: #0a2530; }
.omaw .ds-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.omaw .ds-field > label { color: #0a2530; font-size: 13.5px; font-weight: 600; }
.omaw .ds-hint { color: #56656b; font-size: 12.5px; font-weight: 600; line-height: 1.4; }
.omaw .ds-input { box-sizing: border-box; width: 100%; min-width: 0; height: 42px; padding: 0 14px; border: 0; border-radius: 13px; background: #f4f2ee;
  box-shadow: inset 0 2px 5px rgba(10, 37, 48, 0.1), inset 0 1px 1px rgba(10, 37, 48, 0.06), inset 0 -1px 0 rgba(255, 255, 255, 0.9);
  color: #0a2530; font: inherit; font-size: 14px; outline: none; }
.omaw .ds-input::placeholder { color: #56656b; }
.omaw textarea.ds-input { height: auto; min-height: 96px; padding: 11px 14px; line-height: 1.45; resize: vertical; }
.omaw select.ds-input { padding-right: 10px; cursor: pointer; }
.omaw .ds-check { display: flex; align-items: flex-start; gap: 10px; color: #3e4d53; font-size: 14px; font-weight: 600; line-height: 1.4; cursor: pointer; }
.omaw .ds-check input { width: 17px; height: 17px; margin: 1px 0 0; accent-color: #2e5262; }
.omaw .ds-dialog-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 4px; }
.omaw .ds-cushion { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 8px;
  background: #f4f2ee; box-shadow: inset 0 0 0 1px rgba(20, 35, 46, 0.05); color: #14232e; font-size: 14px; font-weight: 500; line-height: 18px; white-space: nowrap; }
.omaw .ds-cushion:hover:not(:disabled) { background: #ece9e4; }
.omaw .ds-cushion[data-tone="navy"] { background: #000; box-shadow: inset 2px 0 6px #8a847e40, inset 0 -3px 5px #00000073, inset 0 2px 3px #ffffff47; color: #fff; }
.omaw .ds-cushion[data-tone="navy"]:hover:not(:disabled) { background: #262422; }
.omaw .ds-cushion:disabled { cursor: not-allowed; opacity: 0.6; }

/* Posts as their platform draws them (components/native-preview.css). */
.omaw .np { overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 1px rgba(10, 37, 48, 0.1); color: #0f1419;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 15px; line-height: 1.4; overflow-wrap: anywhere; text-align: left; }
.omaw .np p { margin: 0; }
.omaw .np-link { color: #1d9bf0; }
.omaw .np-mark { display: block; flex: none; width: auto; max-width: 24px; }
.omaw .np-mark-any { color: #6b7a80; }
.omaw .np-tile { display: inline-grid; flex: none; place-items: center; border-radius: 28%; color: #fff; }
.omaw .np-tile-letter { font-family: system-ui, sans-serif; font-size: 0.8em; font-weight: 800; line-height: 1; }
.omaw .np-tile[data-tone="facebook"] { border-radius: 50%; background: #1877f2; }
.omaw .np-tile[data-tone="slack"] { background: #4a154b; }
.omaw .np-tile[data-tone="email"] { background: #2e5262; }
.omaw .np-tile[data-tone="hacker-news"] { border-radius: 3px; background: #ff6600; }
.omaw .np-tile[data-tone="threads"] { background: #000; }
.omaw .np-tile[data-tone="bluesky"] { background: #1083fe; }
.omaw .np-tile[data-tone="pinterest"] { border-radius: 50%; background: #e60023; }
.omaw .np-face { display: inline-grid; flex: none; place-items: center; overflow: hidden; border-radius: 50%; background: #0a2530; color: #fff; font-weight: 800; }
.omaw .np-face[data-square] { border-radius: 8px; }
.omaw .np-face-other { color: #0a2530; }
.omaw .np-face-other[data-tone="peach"] { background: linear-gradient(135deg, #ffd6c6, #f39a78); }
.omaw .np-face-other[data-tone="sky"] { background: linear-gradient(135deg, #d8ecff, #8cc4f5); }
.omaw .np-face-other[data-tone="mint"] { background: linear-gradient(135deg, #d3f3df, #8fd9ad); }
.omaw .np-face-other[data-tone="lilac"] { background: linear-gradient(135deg, #ece6ff, #b9a8f2); }
.omaw .np-face-other[data-tone="sun"] { background: linear-gradient(135deg, #fff0bf, #f4cc5e); }
.omaw .np-face-other[data-tone="sand"] { background: linear-gradient(135deg, #f4ede4, #dcc9b2); }
.omaw .np-media { display: grid; gap: 2px; overflow: hidden; border-radius: 16px; box-shadow: 0 0 0 1px #cfd9de; }
.omaw .np-media[data-layout="grid"] { grid-template-columns: 1fr 1fr; }
.omaw .np-pic { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 150px; padding: 12px 18px;
  background: linear-gradient(180deg, #f4f2ee 0%, #e8e4dd 100%); color: #56656b; font-size: 12px; line-height: 1.35; text-align: center; }
.omaw .np-media[data-layout="grid"] .np-pic { height: 120px; }
.omaw .np-pic span { display: -webkit-box; max-width: 46ch; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.omaw .np-fold-text { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; white-space: pre-wrap; }
.omaw .np-fold-text[data-lines="3"] { -webkit-line-clamp: 3; } .omaw .np-fold-text[data-lines="4"] { -webkit-line-clamp: 4; }
.omaw .np-fold-text[data-lines="5"] { -webkit-line-clamp: 5; } .omaw .np-fold-text[data-lines="6"] { -webkit-line-clamp: 6; }
.omaw .np-fold-text[data-lines="8"] { -webkit-line-clamp: 8; } .omaw .np-fold-text[data-lines="40"] { -webkit-line-clamp: 40; }
.omaw .np-fold-text[data-open] { display: block; }
.omaw .np-fold-more { margin-top: 2px; color: #536471; font-weight: 600; }
.omaw .np-fold-more:hover:not(:disabled) { background: none; text-decoration: underline; }
.omaw .np-fold-more[hidden] { display: none; }
.omaw .np-act { display: inline-flex; align-items: center; gap: 6px; }
.omaw .np-edit { border-radius: 6px; outline: 1.5px dashed transparent; outline-offset: 3px; cursor: text; transition: outline-color 0.15s ease, background 0.15s ease; }
.omaw .np-edit:hover { outline-color: rgba(10, 110, 126, 0.5); background: rgba(10, 110, 126, 0.04); }
.omaw .np-edit:focus-visible { outline: 2px solid #0a6e7e; }
.omaw .np-edit-area { display: block; box-sizing: border-box; width: 100%; min-height: 0; margin: 0; padding: 0; overflow: hidden; border: 0; border-radius: 6px;
  outline: 2px solid #0a6e7e; outline-offset: 3px; background: rgba(10, 110, 126, 0.05); color: inherit; font: inherit; letter-spacing: inherit; resize: none; white-space: pre-wrap; }
.omaw .np-mb { width: 100%; font-family: -apple-system, "Segoe UI", system-ui, Roboto, sans-serif; }
.omaw .np-mb-row { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 12px; padding: 0 16px 12px; }
.omaw .np-mb-row:first-child { padding-top: 14px; }
.omaw .np-mb-row[data-parent] { padding-bottom: 4px; }
.omaw .np-mb-rail { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.omaw .np-mb-rail i { flex: 1; width: 2px; min-height: 14px; border-radius: 1px; background: #cfd9de; }
.omaw .np-mb-who { overflow: hidden; color: #536471; font-size: 15px; text-overflow: ellipsis; white-space: nowrap; }
.omaw .np-mb-who strong { color: #0f1419; font-weight: 700; }
.omaw .np-mb-replying { display: block; color: #536471; font-size: 15px; }
.omaw .np-mb-text { margin-top: 2px; font-size: 15px; line-height: 20px; white-space: pre-wrap; }
.omaw .np-mb-media { margin-top: 12px; }
.omaw .np-mb-acts { display: flex; justify-content: space-between; max-width: 440px; margin-top: 10px; color: #536471; font-size: 13px; }
.omaw .np-mb-acts .np-act { gap: 4px; }
.omaw .np-mb-end { display: inline-flex; gap: 14px; }
.omaw .np-mb[data-app="threads"] { color: #000; }
.omaw .np-mb[data-app="threads"] .np-mb-acts { justify-content: flex-start; gap: 18px; color: #000; }
.omaw .np-fd { width: 100%; container-type: inline-size; }
.omaw .np-fd-post { display: flex; flex-direction: column; }
.omaw .np-fd-head { display: flex; align-items: flex-start; gap: 8px; padding: 12px 16px 6px; }
.omaw .np-fd-head > div { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.omaw .np-fd-head strong { font-size: 14px; font-weight: 600; }
.omaw .np-fd-head > div > span { display: inline-flex; align-items: center; gap: 4px; color: rgba(0, 0, 0, 0.6); font-size: 12px; }
.omaw .np-fd-more { flex: none; color: #5e5e5e; }
.omaw .np-fd-title { padding: 0 16px 6px; font-size: 16px; font-weight: 700; }
.omaw input.np-fd-title { margin: 0 16px 10px; width: calc(100% - 32px); }
.omaw .np-fd-text { padding: 2px 16px 10px; font-size: 14px; line-height: 20px; white-space: pre-wrap; }
.omaw .np-fd-text:has(> .np-edit-area) { padding-top: 6px; }
.omaw .np-fd-media { margin: 0 0 6px; border-radius: 0; box-shadow: none; }
.omaw .np-fd-acts { display: flex; justify-content: space-around; gap: 4px; margin: 0 12px; padding: 2px 0; border-top: 1px solid #e8e8e8; color: rgba(0, 0, 0, 0.6); font-size: 14px; font-weight: 600; }
.omaw .np-fd-acts .np-act { padding: 10px 8px; white-space: nowrap; }
/* A feed's Like, Comment… bar drops its words before they would wrap letter by letter. */
@container (max-width: 360px) { .omaw .np-fd-acts .np-act > span { display: none; } }
.omaw .np-fd-comments { display: flex; flex-direction: column; gap: 10px; padding: 8px 16px 14px; }
.omaw .np-fd-comment { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px; }
.omaw .np-fd-cbody { min-width: 0; }
.omaw .np-fd-bubble { padding: 8px 12px; border-radius: 0 8px 8px 8px; background: #f2f2f2; }
.omaw .np-fd-cwho { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; }
.omaw .np-fd-cwho strong { font-weight: 600; }
.omaw .np-fd-cwho span { color: rgba(0, 0, 0, 0.6); font-size: 12px; }
.omaw .np-fd-ctext { margin-top: 4px; font-size: 14px; line-height: 20px; white-space: pre-wrap; }
.omaw .np-fd-cacts { display: inline-flex; gap: 8px; margin: 4px 0 0 4px; color: rgba(0, 0, 0, 0.6); font-size: 12px; font-weight: 600; }
.omaw .np-facebook { color: #050505; font-family: "Segoe UI Historic", "Segoe UI", Helvetica, Arial, sans-serif; }
.omaw .np-facebook .np-fd-head strong { font-size: 15px; }
.omaw .np-facebook .np-fd-head > div > span { color: #65676b; font-size: 13px; }
.omaw .np-facebook .np-fd-text { font-size: 15px; }
.omaw .np-facebook .np-fd-acts { border-top-color: #ced0d4; color: #65676b; }
.omaw .np-generic > .np-fd-post { padding-bottom: 10px; }
.omaw .np-generic-them { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; padding: 12px 16px; border-bottom: 1px solid #edf1f3; background: #f7f9fa; font-size: 14px; }
.omaw .np-generic-them p { margin-top: 2px; color: #3e4d53; white-space: pre-wrap; }
.omaw .np-fields { display: grid; gap: 6px; margin: 0; padding: 0 16px 14px; font-size: 13px; }
.omaw .np-fields div { display: grid; grid-template-columns: minmax(90px, 30%) 1fr; gap: 10px; }
.omaw .np-fields dt { color: #536471; font-weight: 600; }
.omaw .np-fields dd { margin: 0; white-space: pre-wrap; }
`;

export const publicationWidget: WidgetSource = {
  title: "OMA publication",
  description: "Preview OMA publications and approve, edit, skip or reschedule them.",
  script: String.raw`
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var SKIP = ${skipChoices};
  var FILM = ${film};
  var ICONS = ${JSON.stringify(iconData)};
  var fresh = {}, forms = {}, notes = {}, opened = {}, answered = {}, unfolded = {};
  var page = { tab: "all" };
  var folds = [];

  // ---- Icons and marks, drawn as inline SVG.
  function icon(name, size, stroke, cls) {
    var data = ICONS[name];
    if (!data) return null;
    var custom = !Array.isArray(data);
    var attrs = { viewBox: custom ? data.vb : "0 0 24 24", width: size, height: size, "aria-hidden": "true", class: cls || null };
    if (!custom) {
      attrs.fill = "none"; attrs.stroke = "currentColor"; attrs["stroke-width"] = stroke || 2;
      attrs["stroke-linecap"] = "round"; attrs["stroke-linejoin"] = "round";
    }
    return O.svg("svg", attrs, (custom ? data.els : data).map(function (el) { return O.svg(el[0], el[1]); }));
  }
  var TILES = { facebook: ["facebook", "f"], slack: ["slack", "#"], "hacker-news": ["hacker-news", "Y"], hackernews: ["hacker-news", "Y"],
    threads: ["threads", "@"], bluesky: ["bluesky", "b"], pinterest: ["pinterest", "P"], email: ["email", "@"] };
  // Logos the Console serves (the logos in components/design-system/art.ts), loaded from its own address.
  var LOGOS = ["x", "linkedin", "youtube", "github", "discord", "reddit", "ghost", "wordpress", "webflow", "elevenlabs", "listmonk", "umami",
    "openrouter", "whatsapp", "telegram", "slack", "cloudflare", "tiktok", "instagram"];
  /** A platform's mark (components/native/mark.tsx): its logo, its coloured tile, or a globe. */
  function mark(platform, size) {
    var key = str(platform) === "twitter" ? "x" : str(platform);
    var src = LOGOS.indexOf(key) >= 0 ? O.consoleLink("/design-system/logos/" + key + ".svg") : "";
    if (src) {
      var img = h("img", { src: src, alt: "", "aria-hidden": "true", class: "np-mark" });
      img.style.height = size + "px";
      return img;
    }
    var tile = TILES[key];
    if (tile) {
      var node = h("span", { class: "np-tile", "data-tone": tile[0], "aria-hidden": "true" }, h("span", { class: "np-tile-letter", text: tile[1] }));
      node.style.width = size + "px"; node.style.height = size + "px"; node.style.fontSize = size + "px";
      return node;
    }
    return icon("globe", size, 2, "np-mark np-mark-any");
  }

  // ---- What a draft is (lib/draft-identity.ts, lib/publication-labels.ts).
  var NAMES = { linkedin: "LinkedIn", x: "X", twitter: "X", facebook: "Facebook", instagram: "Instagram", reddit: "Reddit",
    threads: "Threads", bluesky: "Bluesky", mastodon: "Mastodon", youtube: "YouTube", tiktok: "TikTok", discord: "Discord",
    slack: "Slack", telegram: "Telegram", whatsapp: "WhatsApp", pinterest: "Pinterest", wordpress: "WordPress", ghost: "Ghost",
    webflow: "Webflow", github: "GitHub", "hacker-news": "Hacker News", hackernews: "Hacker News", hn: "Hacker News",
    "google-business-profile": "Google Business Profile" };
  function platformName(p) { return NAMES[str(p)] || O.platform(p) || "Post"; }
  function has(set, key) { return set.indexOf(str(key)) >= 0; }
  var CHATS = ["discord", "slack", "telegram", "whatsapp"], MICRO = ["x", "twitter", "threads", "bluesky", "mastodon"];
  var NEWS = ["email", "listmonk"], BLOGS = ["wordpress", "ghost", "webflow"], HANDLES = ["x", "twitter", "threads", "bluesky", "mastodon", "instagram", "tiktok"];
  var THREAD = /\n[ \t]*---[ \t]*\n/;
  function content(pub) { return O.isObject(pub.content) ? pub.content : {}; }
  function shape(pub) {
    var kind = str(pub.kind), p = str(pub.platform), media = list(content(pub).media);
    if (kind === "directory-listing") return "listing";
    if (kind === "product-launch") return "launch";
    if (kind === "pull-request") return "pull-request";
    if (kind === "profile-update") return "profile";
    if (kind === "reply") {
      if (pub.answers === "review") return "review-reply";
      if (pub.answers === "message" || has(CHATS, p)) return "message";
      if (pub.answers === "comment" || has(MICRO, p)) return "reply";
      return "comment";
    }
    if (has(NEWS, p)) return "newsletter";
    if (has(BLOGS, p)) return "article";
    if (p === "youtube" || (p === "tiktok" && media.some(function (m) { return m.kind === "video"; }))) return "video";
    if (has(CHATS, p)) return "message";
    if (has(MICRO, p) && THREAD.test(str(content(pub).text))) return "thread";
    if (p === "instagram" && media.length > 1) return "carousel";
    return "post";
  }
  var SHAPE_WORDS = { post: "post", thread: "thread", carousel: "carousel", video: "video", newsletter: "newsletter", article: "article",
    comment: "comment", reply: "reply", message: "message", "review-reply": "reply to a review", listing: "listing", launch: "launch",
    "pull-request": "pull request", profile: "profile update" };
  function shapeLabel(pub) {
    var s = shape(pub);
    var fixed = { comment: pub.platform === "youtube" || pub.platform === "tiktok" ? "Comment on a video" : "Comment on a post",
      reply: pub.answers === "comment" ? "Reply to a comment" : "Reply to a post", message: pub.target ? "Reply in a chat" : "Chat message",
      "review-reply": "Reply to a review", newsletter: "Newsletter issue", article: "Blog article", listing: "Directory listing",
      launch: "Product launch", "pull-request": "Pull request", profile: "Profile update" }[s];
    if (fixed) return fixed;
    var word = s === "post" && pub.platform === "pinterest" ? "pin" : SHAPE_WORDS[s] || "post";
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  function account(pub) { return O.isObject(pub.account) ? pub.account : {}; }
  function handleOf(pub) { return str(account(pub).handle).replace(/^@/, ""); }
  function ownAccount(pub) {
    var handle = handleOf(pub);
    return str(account(pub).displayName) || (handle ? (has(HANDLES, pub.platform) ? "@" + handle : handle) : "");
  }
  function personName(platform, person) {
    if (!O.isObject(person)) return "";
    var plain = str(person.handle).replace(/^@/, "") || (has(HANDLES, platform) || platform === "reddit" ? str(person.author).replace(/^@/, "") : "");
    if (platform === "reddit" && plain) return "u/" + plain;
    if (has(HANDLES, platform) && plain) return "@" + plain;
    return str(person.authorName) || str(person.author) || plain;
  }
  function isSubmission(pub) { return pub.kind === "directory-listing" || pub.kind === "product-launch"; }
  function place(pub) {
    var s = shape(pub);
    if (s === "listing" || s === "launch") return platformName(pub.platform);
    if (s === "pull-request") return str(account(pub).id) || "GitHub";
    if (s === "newsletter") return str(account(pub).displayName) || "Newsletter";
    if (has(["hacker-news", "hackernews", "hn"], pub.platform)) return "Hacker News";
    var them = pub.target ? personName(str(pub.platform), pub.target) : "";
    return them || ownAccount(pub) || platformName(pub.platform);
  }
  function who(pub) {
    var handle = handleOf(pub);
    var name = str(account(pub).displayName) || handle || (pub.accountChoice === "choose" ? "Your account"
      : pub.delivery === "person" ? "You" : platformName(pub.platform));
    return { name: name, handle: handle };
  }
  function initialOf(name) { return str(name).replace(/^[@#]|^u\//, "").trim().slice(0, 1).toUpperCase() || "·"; }

  // ---- A campaign's colour (lib/campaign-tone.ts, app/onboarding/campaign-look.ts).
  var WORDS = [[/\bai\b.*(search|answer|citation)|\b[ag]eo\b|citation|llm/i, "AEO"], [/technical|site health|crawl|index/i, "Tech SEO"],
    [/\babm\b|named account/i, "ABM"], [/\bvs\b|comparison pages?|alternatives to/i, "VS"], [/tutorial|\bdocs\b|developer/i, "Docs"],
    [/\bpr\b|authority|backlink|outreach|press/i, "PR"], [/social|community|founder posts/i, "Social"], [/launch|release/i, "Launch"],
    [/recruit|hiring|talent/i, "Recruit"], [/email|newsletter|nurture/i, "Email"], [/director|listing/i, "Listings"], [/discord/i, "Discord"],
    [/\bseo\b|search|content|commercial page/i, "SEO"], [/\bads?\b|paid|ppc/i, "Ads"], [/video|youtube/i, "Video"]];
  var WORD_TONES = { SEO: "mint", AEO: "sky", Social: "lemon", ABM: "peach", Docs: "lilac", Launch: "coral", Email: "pink", VS: "beige", Listings: "sky" };
  var SPARE = ["lilac", "coral", "pink", "beige"];
  function hash(text) {
    var value = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) { value ^= text.charCodeAt(i); value = Math.imul(value, 0x01000193) >>> 0; }
    return value;
  }
  function campaignTone(id, name) {
    var known = WORDS.filter(function (pair) { return pair[0].test(str(name)); })[0];
    return (known && WORD_TONES[known[1]]) || SPARE[hash(str(id)) % SPARE.length];
  }

  // ---- Times (approvals/queue.ts, lib/campaign-overview.ts), in the viewer's own zone.
  function zone() { return O.view.context.timeZone || undefined; }
  function fmt(at, options) {
    try { return new Intl.DateTimeFormat(undefined, Object.assign({ timeZone: zone() }, options)).format(at); } catch (e) { return at.toLocaleString(); }
  }
  function time(value) { var at = value ? Date.parse(value) : NaN; return isFinite(at) ? at : null; }
  function dayTime(at) {
    try {
      return new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone() })
        .format(new Date(at)).replace(",", "");
    } catch (e) { return O.dateTime(at); }
  }
  function dayKey(at) { return fmt(new Date(at), { year: "numeric", month: "2-digit", day: "2-digit" }); }
  function daysFrom(at, now) {
    var a = dayKey(at).split(/\D+/), b = dayKey(now).split(/\D+/);
    var ua = Date.UTC(+a[2] || 0, (+a[0] || 1) - 1, +a[1] || 1), ub = Date.UTC(+b[2] || 0, (+b[0] || 1) - 1, +b[1] || 1);
    if (!isFinite(ua - ub) || a.length < 3) return Math.round((at - now) / 86400000);
    return Math.round((ua - ub) / 86400000);
  }
  function clock(at) { return fmt(new Date(at), { hour: "numeric", minute: "2-digit" }); }
  function shortWhen(at, now) {
    var days = daysFrom(at, now);
    if (days === 0) return clock(at);
    if (days === 1) return "Tomorrow " + clock(at);
    if (days > 1 && days < 7) return fmt(new Date(at), { weekday: "short" }) + " " + clock(at);
    return fmt(new Date(at), { month: "short", day: "numeric" });
  }
  function goesOutAt(at, now) {
    var days = daysFrom(at, now);
    if (days === 0) return "at " + clock(at);
    if (days === 1) return "tomorrow at " + clock(at);
    return "on " + (days > 1 && days < 7 ? fmt(new Date(at), { weekday: "short" }) : fmt(new Date(at), { month: "short", day: "numeric" })) + " at " + clock(at);
  }
  function spelledWait(since, now) {
    var minutes = Math.max(1, Math.floor((now - since) / 60000));
    if (minutes < 60) return minutes + (minutes === 1 ? " minute" : " minutes");
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + (hours === 1 ? " hour" : " hours");
    var days = Math.floor(hours / 24);
    return days + (days === 1 ? " day" : " days");
  }
  function sendVerb(s) { return s === "newsletter" ? "send" : s === "video" || s === "article" ? "publish" : "post"; }
  /** The launch film while it waits: it asks whether they like it, and goes out whenever they say yes. */
  function asksFilm(pub) { return pub.launchFilm === true && pub.status === "pending_approval" && !pub.platformWait; }
  function approveLabel(pub, now) {
    if (pub.kind === "profile-update") return "I’ll update it";
    if (pub.delivery === "person") return "Approve";
    if (asksFilm(pub)) return FILM.yes;
    var s = shape(pub);
    if (s === "listing" || s === "launch") return "Approve and submit";
    if (s === "pull-request") return "Approve and open it";
    var at = time(pub.scheduledAt);
    if (at === null) return "Approve";
    return "Approve and " + sendVerb(s) + " " + (at <= now ? "now" : shortWhen(at, now));
  }
  /** A card's footer: "Goes live Tue 10:00", "Was due Mon 13:00", "Post it by Wed 09:00". */
  function cardWhen(pub, now, issue) {
    var by = pub.delivery === "person" ? time(pub.postBy) : null;
    if (by !== null && !issue) return by > now ? ["Post it by " + dayTime(by), false] : ["Its thread may have gone cold", true];
    if (asksFilm(pub) && !issue) return [FILM.when, false];
    var at = pub.delivery === "person" ? null : time(pub.scheduledAt);
    if (at === null) return [pub.status === "pending_approval" ? "Goes out when you approve it" : "", false];
    if (at <= now && (issue || pub.status === "pending_approval")) return ["Was due " + dayTime(at), true];
    return ["Goes live " + dayTime(at), false];
  }

  // ---- Lengths (components/native-preview.tsx).
  var POST_LIMITS = { x: 280, twitter: 280, linkedin: 3000, instagram: 2200, threads: 500, bluesky: 300, discord: 2000, reddit: 40000,
    facebook: 63206, tiktok: 2200, youtube: 5000, pinterest: 500, telegram: 4096, whatsapp: 4096, "google-business-profile": 1500 };
  var REPLY_LIMITS = Object.assign({}, POST_LIMITS, { linkedin: 1250, facebook: 8000, reddit: 10000, youtube: 10000, "google-business-profile": 4096 });
  var LINK = /https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/g;
  function counted(platform, text) {
    if (platform === "x" || platform === "twitter") return Array.from(text.replace(LINK, "")).length + (text.match(LINK) || []).length * 23;
    return Array.from(text).length;
  }
  function budget(pub, text) {
    if (isSubmission(pub)) return null;
    var limit = (pub.kind === "reply" ? REPLY_LIMITS : POST_LIMITS)[str(pub.platform)];
    if (!limit) return null;
    var parts = text.split(THREAD).map(function (part) { return counted(str(pub.platform), part.trim()); });
    var used = Math.max.apply(null, parts);
    return { used: used, limit: limit, over: parts.some(function (part) { return part > limit; }) };
  }
  function numberText(n) { try { return new Intl.NumberFormat("en").format(n); } catch (e) { return String(n); } }

  // ---- Tool calls.
  function input() { return O.view.input || {}; }
  function campaignOf(pub) { return str(pub.campaignId) || str(input().campaign_id) || str(input().campaign); }
  function keyOf(pub) { return campaignOf(pub) + "/" + str(pub.id); }
  function ids(pub) { return { campaign_id: campaignOf(pub), publication_id: str(pub.id) }; }
  /** Whether the chat edits the draft's words in place; a launch, listing, pull request or profile update it can't. */
  function editsHere(pub) { return ["listing", "launch", "pull-request", "profile"].indexOf(shape(pub)) < 0; }
  /** The draft's editor page in the Console (draftEditorPath), or "" when the Console's address is unknown. */
  function editorLink(pub) {
    return O.consoleLink("/campaigns/" + encodeURIComponent(campaignOf(pub)) + "/drafts/" + encodeURIComponent(str(pub.id)) + "?from=approvals");
  }
  function note(key, text, tone) { notes[key] = { text: text, tone: tone }; }
  function current(pub) { return fresh[keyOf(pub)] || pub; }

  function reload(pub) {
    return O.callTool("read_publication", ids(pub)).then(function (answer) {
      if (O.isObject(answer.data)) fresh[keyOf(pub)] = answer.data;
      return answer;
    });
  }
  /** The busy key of one of a publication's buttons: while one works, the others wait. */
  function buttonKey(key, name) { return "publication/" + key + "#" + name; }
  /** Run one write from the button named, then read the publication again so the card shows its new revision and status. */
  function write(pub, name, tool, args, after) {
    var key = keyOf(pub);
    note(key, "Working…", "busy");
    O.render();
    O.hold(buttonKey(key, name), O.callTool(tool, Object.assign(ids(pub), args)).then(function (answer) {
      var message = answer.data && typeof answer.data.message === "string" ? answer.data.message : "Done.";
      forms[key] = null;
      return reload(pub).catch(function () { return null; }).then(function () {
        note(key, message, "ok");
        if (after) after();
        O.render();
      });
    }, function (error) {
      note(key, error.message, "error");
      O.render();
    }));
  }
  function formOf(key) { return forms[key] || (forms[key] = { mode: null }); }
  function chosenAccount(pub, key) {
    return pub.accountChoice === "choose" && forms[key] && forms[key].account ? { account_id: forms[key].account } : {};
  }
  function scheduleArgs(pub) { return O.num(pub.scheduleVersion) ? { schedule_version: pub.scheduleVersion } : {}; }
  function shortened(pub) { var c = content(pub); return O.num(c.textLength) !== null && c.textLength > str(c.text).length; }

  /** Open a form on the review. A queue card holds shortened text: read the whole post before editing it. */
  function openForm(pub, key, mode) {
    var form = formOf(key);
    if (mode === "edit" && shortened(pub)) {
      note(key, "Loading the whole post…", "busy");
      O.render();
      O.hold(buttonKey(key, "edit"), reload(pub).then(function () { notes[key] = null; formOf(key).mode = mode; O.render(); },
        function (error) { note(key, error.message, "error"); O.render(); }));
      return;
    }
    form.mode = form.mode === mode ? null : mode;
    notes[key] = null;
    O.render();
  }

  // ---- Words as the platform shows them.
  /** Markdown an agent wrote, as plain paragraphs: links keep their words and marks go. */
  function plain(text) {
    return str(text).replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|\*|_|~~)(?=\S)([^*_~]+?)\1/g, "$2").replace(/^#{1,6}\s+/gm, "").replace(/\u0060/g, "");
  }
  function prose(text, cls) {
    var parts = plain(text).split(/\n\s*\n/).map(function (part) { return part.trim(); }).filter(Boolean);
    return h("div", { class: cls }, parts.map(function (part) { return h("p", { text: part }); }));
  }
  function folded(key, text, lines, label, cls) {
    var body = h("div", { class: "np-fold-text", "data-lines": lines, "data-open": unfolded[key] ? "" : null, text: text });
    var more = h("button", { type: "button", class: "np-fold-more", hidden: "hidden", text: label, onClick: function (event) {
      event.stopPropagation();
      unfolded[key] = true;
      body.setAttribute("data-open", "");
      more.hidden = true;
    } });
    if (!unfolded[key]) folds.push([body, more]);
    return h("div", { class: "np-fold" + (cls ? " " + cls : "") }, [body, more]);
  }
  function measureFolds() {
    folds.forEach(function (pair) { if (pair[0].isConnected && pair[0].scrollHeight > pair[0].clientHeight + 1) pair[1].hidden = false; });
    folds = [];
  }
  /** The post's words: folded, or, while the owner corrects them, a box in the platform's own type. */
  function words(view, cls, lines, label) {
    var edit = view.edit;
    if (edit && edit.editing) {
      var area = h("textarea", { class: "np-edit-area", "aria-label": "The post", maxlength: 40000, value: edit.text, onInput: function (event) {
        edit.change(event.target.value);
        area.style.height = "auto";
        area.style.height = area.scrollHeight + "px";
      } });
      setTimeout(function () { area.style.height = area.scrollHeight + "px"; }, 0);
      return h("div", { class: cls }, area);
    }
    var text = view.text + (view.cut ? " …" : "");
    var node = folded(view.key + cls, text, lines, label, cls + (edit ? " np-edit" : ""));
    if (edit) {
      node.setAttribute("role", "button");
      node.setAttribute("tabindex", "0");
      node.setAttribute("aria-label", "Correct the post");
      node.addEventListener("click", function (event) { if (!event.target.closest(".np-fold-more")) edit.start(); });
    }
    return node;
  }
  function face(name, size, square, other) {
    var node = h("span", { class: "np-face" + (other ? " np-face-other" : ""), "data-square": square ? "" : null, "aria-hidden": "true",
      "data-tone": other ? ["peach", "sky", "mint", "lilac", "sun", "sand"][Array.from(name).reduce(function (sum, letter) { return sum + letter.charCodeAt(0); }, 0) % 6] : null,
      text: initialOf(name) });
    node.style.width = size + "px"; node.style.height = size + "px"; node.style.fontSize = Math.round(size * (other ? 0.42 : 0.45)) + "px";
    return node;
  }
  /** Pictures and videos: the files themselves aren't in the widget, so each is a frame with what it shows. */
  function media(pub, cls) {
    var items = list(content(pub).media).filter(function (m) { return O.isObject(m) && m.role !== "cover"; });
    if (!items.length) return null;
    var shown = items.slice(0, 4);
    return h("div", { class: "np-media " + cls, "data-count": shown.length, "data-layout": shown.length > 1 ? "grid" : null }, shown.map(function (m) {
      return h("div", { class: "np-pic", "data-kind": str(m.kind) }, [icon(m.kind === "video" ? "play" : "image", 22, 1.8),
        h("span", { text: str(m.alt) || str(m.title) || O.words(m.kind) })]);
    }));
  }
  function act(name, size, label) { return h("span", { class: "np-act" }, [icon(name, size, 2), label ? h("span", { text: label }) : null]); }

  function feedLook(pub, view, app) {
    var name = who(pub).name, square = app === "linkedin";
    var acts = h("footer", { class: "np-fd-acts", "aria-hidden": "true" }, app === "linkedin"
      ? [act("thumbsUp", 17, "Like"), act("messageCircle", 17, "Comment"), act("repeat2", 17, "Repost"), act("send", 17, "Send")]
      : [act("thumbsUp", 17, "Like"), act("messageCircle", 17, "Comment"), act("share", 17, "Share")]);
    var t = O.isObject(pub.target) ? pub.target : null;
    var s = shape(pub);
    if (!t || s === "post") {
      return h("article", { class: "np np-fd np-" + app, "aria-label": "Preview on " + platformName(app) }, h("div", { class: "np-fd-post" }, [
        h("header", { class: "np-fd-head" }, [face(name, 48, square), h("div", {}, [h("strong", { text: name }),
          h("span", {}, [app === "linkedin" ? "Now · " : "Just now · ", icon("earth", 12, 2)])]), icon("more", 18, 2, "np-fd-more")]),
        words(view, "np-fd-text", app === "linkedin" ? 3 : 5, app === "linkedin" ? "…more" : "See more"),
        media(pub, "np-fd-media"), acts
      ]));
    }
    var post = s === "reply" && O.isObject(t.parent) ? t.parent : t;
    var them = personName(str(pub.platform), post) || "Original post";
    return h("article", { class: "np np-fd np-" + app, "aria-label": "Preview on " + platformName(app) }, [
      h("div", { class: "np-fd-post" }, [
        h("header", { class: "np-fd-head" }, [face(them, 48, false, true), h("div", {}, [h("strong", { text: them }), h("span", {}, ["Earlier · ", icon("earth", 12, 2)])])]),
        post.title ? h("p", { class: "np-fd-title", text: str(post.title) }) : null,
        post.text ? folded(view.key + "their", str(post.text), 4, app === "linkedin" ? "…more" : "See more", "np-fd-text") : null,
        acts
      ]),
      h("div", { class: "np-fd-comments" }, [
        h("div", { class: "np-fd-comment", "data-ours": "" }, [face(name, 40, square), h("div", { class: "np-fd-cbody" }, [
          h("div", { class: "np-fd-bubble" }, [h("span", { class: "np-fd-cwho" }, [h("strong", { text: name }), h("span", { text: "now" })]),
            words(view, "np-fd-ctext", 6, "…more")]),
          h("span", { class: "np-fd-cacts", "aria-hidden": "true", text: "Like | Reply" })
        ])])
      ])
    ]);
  }
  function microLook(pub, view) {
    var app = pub.platform === "twitter" ? "x" : str(pub.platform);
    var me = who(pub), t = O.isObject(pub.target) ? pub.target : null;
    var parts = shape(pub) === "thread" ? view.text.split(THREAD) : [view.text];
    function acts() {
      return h("div", { class: "np-mb-acts", "aria-hidden": "true" }, app === "threads"
        ? [act("heart", 17), act("messageCircle", 17), act("repeat2", 17), act("send", 17)]
        : [act("messageCircle", 16), act("repeat2", 16), act("heart", 16), app === "x" ? act("barChart2", 16) : null,
          h("span", { class: "np-mb-end" }, app === "x" ? [icon("bookmark", 16, 2), icon("share", 16, 2)] : [icon("more", 16, 2)])]);
    }
    var rows = [];
    if (t) {
      var them = str(t.authorName) || str(t.author) || "Original post";
      var handle = str(t.handle).replace(/^@/, "");
      rows.push(h("div", { class: "np-mb-row", "data-parent": "" }, [h("span", { class: "np-mb-rail" }, [face(them, 40, false, true), h("i")]),
        h("div", { class: "np-mb-body" }, [h("div", { class: "np-mb-who" }, [h("strong", { text: them }), handle ? h("span", { text: " @" + handle }) : null]),
          t.text ? h("p", { class: "np-mb-text", text: str(t.text) }) : null, acts()])]));
    }
    parts.forEach(function (part, index) {
      var replying = t && index === 0 && app !== "threads" ? personName(str(pub.platform), t) : "";
      var partView = Object.assign({}, view, { text: part, cut: view.cut && index === parts.length - 1, key: view.key + index,
        edit: parts.length > 1 ? null : view.edit });
      rows.push(h("div", { class: "np-mb-row", "data-ours": "" }, [
        h("span", { class: "np-mb-rail" }, [face(me.name, 40), index < parts.length - 1 ? h("i") : null]),
        h("div", { class: "np-mb-body" }, [
          h("div", { class: "np-mb-who" }, [h("strong", { text: me.name }), me.handle ? h("span", { text: " @" + me.handle }) : null,
            h("span", { text: " · " + (t ? "your reply" : parts.length > 1 ? (index + 1) + "/" + parts.length : "now") })]),
          replying ? h("span", { class: "np-mb-replying" }, ["Replying to ", h("span", { class: "np-link", text: replying })]) : null,
          words(partView, "np-mb-text", 40, "Show more"),
          index === 0 ? media(pub, "np-mb-media") : null,
          acts()
        ])
      ]));
    });
    return h("article", { class: "np np-mb", "data-app": app, "aria-label": "Preview on " + platformName(app) }, rows);
  }
  function genericLook(pub, view) {
    var me = who(pub), t = O.isObject(pub.target) ? pub.target : null;
    var them = t ? personName(str(pub.platform), t) : "";
    var c = content(pub);
    return h("article", { class: "np np-fd np-generic", "aria-label": "Preview on " + platformName(pub.platform) }, [
      t && t.text ? h("div", { class: "np-generic-them" }, [face(them || "?", 32, false, true),
        h("div", {}, [h("strong", { text: them || "Original post" }), h("p", { text: str(t.text) })])]) : null,
      h("div", { class: "np-fd-post" }, [
        h("header", { class: "np-fd-head" }, [face(me.name, 40), h("div", {}, [h("strong", { text: me.name }),
          h("span", { text: (me.handle ? "@" + me.handle + " · " : "") + platformName(pub.platform) })]), icon("sparkles", 16, 2, "np-fd-more")]),
        // A website change leads with what it does for the owner; its title is written for GitHub.
        pub.outcome ? h("p", { class: "np-fd-title", text: str(pub.outcome) })
          : c.title || (view.edit && view.edit.editing && view.edit.title !== undefined) ? titleWords(view, str(c.title)) : null,
        words(view, "np-fd-text", 8, "more"),
        media(pub, "np-fd-media")
      ]),
      list(c.fields).length ? h("dl", { class: "np-fields" }, list(c.fields).map(function (field) {
        return h("div", {}, [h("dt", { text: str(field.label) }), h("dd", { text: str(field.value) })]);
      })) : null
    ]);
  }
  function titleWords(view, title) {
    var edit = view.edit;
    if (edit && edit.editing && edit.title !== undefined) {
      return h("input", { class: "np-fd-title np-edit-area", "aria-label": "The title", value: edit.title, onInput: function (event) { edit.changeTitle(event.target.value); } });
    }
    return h("p", { class: "np-fd-title", text: title });
  }
  /** The draft the way it will look where it goes out (components/native-preview.tsx). */
  function preview(pub, view) {
    var p = str(pub.platform);
    if (p === "linkedin" || p === "facebook") return feedLook(pub, view, p);
    if (has(MICRO, p)) return microLook(pub, view);
    return genericLook(pub, view);
  }

  // ---- Pieces every review shares (approvals/detail-parts.tsx).
  function detailHead(markNode, placeText, kind, campaign, close) {
    return h("div", { class: "ap-dh" }, [markNode, h("strong", { text: placeText }), kind ? h("span", { class: "k", text: kind }) : null,
      campaign ? h("span", { class: "cp", text: campaign }) : null,
      close ? h("button", { type: "button", class: "apx-close", "aria-label": "Close", text: "×", onClick: close }) : null]);
  }
  function askBox(placeholder, busy, onSend) {
    var field = h("input", { placeholder: placeholder, maxlength: 4000, "aria-label": placeholder, onInput: function () { O.disable(send, !field.value.trim()); } });
    var send = h("button", { type: "submit", class: "cb pri q-cush ap-send", busy: busy, "aria-label": "Send", disabled: true }, icon("arrowUp", 17, 2.6));
    return h("form", { class: "askb oma-write", onSubmit: function (event) {
      event.preventDefault();
      var text = field.value.trim();
      if (text) onSend(text);
    } }, [field, send]);
  }
  function technical(lines) {
    var shown = lines.filter(Boolean);
    if (!shown.length) return null;
    return h("details", { class: "tech" }, [h("summary", {}, [icon("chevronDown", 15, 2.6), "Technical details"]), h("pre", { text: shown.join("\n") })]);
  }
  function statusLine(message) {
    if (!message) return null;
    if (message.tone === "ok") return h("div", { class: "flash", role: "status" }, [icon("circleCheck", 18, 2.4), h("span", { text: message.text })]);
    if (message.tone === "error") return h("p", { class: "ds-problem", role: "alert", text: message.text });
    return h("p", { class: "ap-note ap-busy", role: "status", text: message.text });
  }
  function consoleButton(path, label) {
    var link = O.consoleLink(path);
    return link ? h("button", { type: "button", class: "ap-open", opens: link }, [label || "Open in Console", icon("arrowUpRight", 13, 2)]) : null;
  }

  // ---- Skip (components/skip-draft.tsx): the dialog's reasons, words and "Make a better one", in place. The launch
  // film's asks what to change instead, and has no box to tick: saying so is asking for it again.
  function remakeByDefault(why, text) { return why.some(function (key) { return key !== "other"; }) || Boolean(text.trim()); }
  function skipPanel(pub, key) {
    var form = formOf(key);
    form.why = form.why || [];
    if (form.note === undefined) form.note = "";
    var c = content(pub), film = asksFilm(pub), remade = !film && Boolean(pub.remadeAfter);
    function said() { return form.why.length > 0 || Boolean(form.note.trim()); }
    function remake() { return film || (!remade && (form.remake === undefined ? remakeByDefault(form.why, form.note) : form.remake)); }
    var check = film || remade ? null : h("input", { type: "checkbox", checked: remake(), onChange: function (event) { form.remake = event.target.checked; } });
    var skip = h("button", { type: "button", class: "ds-cushion", busy: buttonKey(key, "skip"), "data-tone": "navy", "data-size": "control", disabled: !said(), text: film ? FILM.change.send : "Skip", onClick: function () {
      var args = { revision: pub.revision, why: form.why.slice() };
      if (form.note.trim()) args.note = form.note.trim();
      if (remake() && said()) args.remake = true;
      write(pub, "skip", "skip_publication", args);
    } });
    var bare = h("button", { type: "button", class: "ds-cushion", busy: buttonKey(key, "skip-bare"), "data-size": "control", text: film ? FILM.change.none : "Skip without a reason", onClick: function () {
      write(pub, "skip-bare", "skip_publication", { revision: pub.revision, why: [] });
    } });
    function sync() { O.disable(skip, !said()); if (check) check.checked = remake(); }
    var choices = SKIP.filter(function (reason) { return film ? FILM.reasons.indexOf(reason.key) >= 0 : reason.key !== "weak_media" || list(c.media).length > 0; });
    var title = film ? FILM.change.title : "Why skip it?", words = film ? FILM.change.words : "In your words (optional)";
    return h("div", { class: "ap-skip oma-write", role: "group", "aria-label": title }, [
      h("div", { class: "ds-dialog-head" }, [h("h2", { text: title }),
        h("button", { type: "button", class: "apx-close", "aria-label": "Close", text: "×", onClick: function () { form.mode = null; O.render(); } })]),
      h("p", { class: "ds-dialog-sub", text: film ? FILM.change.about : "It won’t go out. You can put it back from History." }),
      h("div", { class: "ds-group" }, [
        h("div", { class: "ds-toggles", role: "group", "aria-label": "Reasons" }, choices.map(function (reason) {
          var label = reason.key === "wrong_place" && pub.platform ? "Not for " + platformName(pub.platform) : reason.label;
          var toggle = h("button", { type: "button", class: "ds-toggle", "aria-pressed": form.why.indexOf(reason.key) >= 0 ? "true" : "false", text: label, onClick: function () {
            var on = form.why.indexOf(reason.key) >= 0;
            form.why = form.why.filter(function (one) { return one !== reason.key; });
            if (!on) form.why.push(reason.key);
            toggle.setAttribute("aria-pressed", on ? "false" : "true");
            sync();
          } });
          return toggle;
        })),
        h("div", { class: "ds-field" }, [h("label", { text: words }),
          h("textarea", { class: "ds-input", rows: 3, maxlength: 500, value: form.note, placeholder: film ? FILM.change.example : "What would make it right?",
            "aria-label": words, onInput: function (event) { form.note = event.target.value; sync(); } })]),
        film ? null : remade ? h("p", { class: "ds-hint", text: "OMA already made this one again after your last skip. Skip it, and OMA leaves the idea out." })
          : h("label", { class: "ds-check" }, [check, "Make a better one"]),
        h("div", { class: "ds-dialog-foot" }, [bare, skip])
      ])
    ]);
  }

  // ---- When it goes out (draft-review.tsx Timing), with Change time and Skip.
  function timing(pub, key, now) {
    var status = str(pub.status), pending = status === "pending_approval";
    var form = formOf(key);
    var at = time(pub.scheduledAt);
    var late = pending && at !== null && at <= now;
    var editable = pub.scheduleEditable && ["draft", "pending_approval", "approved"].indexOf(status) >= 0;
    if (pub.delivery === "person" || asksFilm(pub) || (!pending && !editable)) return null;
    if (form.mode === "schedule") {
      if (form.when === undefined) form.when = O.localInput(late ? null : pub.scheduledAt);
      var save = h("button", { type: "submit", class: "cb wh sm q-cush", busy: buttonKey(key, "time"), text: "Save time" });
      return h("div", { class: "ap-time oma-write" }, h("form", { onSubmit: function (event) {
        event.preventDefault();
        var iso = O.isoWithOffset(form.when);
        if (!iso) { note(key, "Choose a valid date and time.", "error"); O.render(); return; }
        write(pub, "time", "schedule_publication", { revision: pub.revision, schedule_version: O.num(pub.scheduleVersion) || 0, status: pub.status, scheduled_at: iso });
      } }, [
        h("label", { text: "Goes out (your time" + (zone() ? ", " + zone() : "") + ")" }),
        h("input", { class: "ds-input", type: "datetime-local", value: form.when, required: "required", "aria-label": "Goes out", onInput: function (event) { form.when = event.target.value; } }),
        save, h("button", { type: "button", class: "qb", busy: buttonKey(key, "cancel"), text: "Cancel", onClick: function () { form.mode = null; form.when = undefined; O.render(); } })
      ]));
    }
    return h("div", { class: "ap-time" }, [
      h("span", {}, at !== null ? [late ? "Was due " : "Goes out ", h("time", { datetime: str(pub.scheduledAt), text: O.dateTime(pub.scheduledAt) }), " your time"]
        : "Goes out as soon as you approve it."),
      editable ? h("button", { type: "button", class: "qb oma-write", busy: buttonKey(key, "change-time"), text: late ? "Pick a new time" : at !== null ? "Change time" : "Set a time",
        onClick: function () { openForm(pub, key, "schedule"); } }) : null,
      pending ? h("button", { type: "button", class: "qb ap-reject oma-write", busy: buttonKey(key, "ask-skip"), onClick: function () { openForm(pub, key, "skip"); } }, [icon("ban", 15, 2), "Skip"]) : null
    ]);
  }

  /** Where a draft that waits on nobody stands, in one sentence (draft-review.tsx standing). */
  function standing(pub, now) {
    var name = platformName(pub.platform), status = str(pub.status), at = time(pub.scheduledAt);
    if (O.isObject(pub.skipped) && pub.skipped.message) return str(pub.skipped.message);
    if (status === "skipped") return "Skipped. It won’t go out.";
    if (status === "published") return pub.result && pub.result.postedByPerson ? "You posted it on " + name + "." : "It went out on " + name + ".";
    if (status === "approved" && pub.delivery === "person") return "Approved. It waits for you to post it from your account.";
    if (status === "approved" && at !== null && at > now) return "Approved. It goes out " + goesOutAt(at, now) + ".";
    if (status === "approved" || status === "publishing") return "Approved. The publisher is sending it.";
    if (status === "failed") return (pub.deliveryIssue && str(pub.deliveryIssue.error)) || "It didn’t go out.";
    if (status === "draft") return "A draft. It isn’t waiting for your approval yet.";
    return "";
  }
  function remadeLine(remade) {
    var why = list(remade.why), text = str(remade.note);
    var reasons = why.filter(function (key) { return key !== "other" || !text; }).map(function (key) {
      var found = SKIP.filter(function (reason) { return reason.key === key; })[0];
      return found ? found.label : O.words(key);
    });
    var shortText = text.length > 80 ? text.slice(0, 79).trim() + "…" : text;
    var said = reasons.length ? reasons.join(", ") : shortText ? "“" + shortText + "”" : "";
    return said ? "Remade after your skip: " + said : "Remade after your skip";
  }
  function notesFor(pub) {
    var out = [], pending = pub.status === "pending_approval";
    if (pending && pub.platformWait && pub.platformWait.reason) out.push(h("p", { class: "ap-note", "data-tone": "late",
      text: "Not posted yet. " + str(pub.platformWait.reason) + " Approve it to try again at the time below, or pick another time." }));
    if (pub.needsConnection && !asksFilm(pub)) out.push(h("p", { class: "ap-note", "data-tone": "late",
      text: "OMA can’t publish this yet. Connect " + (str(pub.needsConnection.name) || platformName(pub.needsConnection.platform || pub.platform)) + " so it can go out." }));
    if (pub.blockedReason && !held(pub)) out.push(h("p", { class: "ap-note", "data-tone": "late", text: str(pub.blockedReason) }));
    if (O.isObject(pub.remadeAfter)) out.push(h("p", { class: "ap-note", text: remadeLine(pub.remadeAfter) }));
    if (pub.personReason) out.push(h("p", { class: "ap-note", text: "You post this one yourself: " + str(pub.personReason) }));
    return out;
  }

  /** One draft open for review, as the chat opens it (draft-review.tsx inside .ap-d.rb-review). */
  function draftReview(original, close) {
    var key = keyOf(original);
    var pub = current(original);
    var c = content(pub), now = Date.now();
    var status = str(pub.status), pending = status === "pending_approval";
    var form = formOf(key);
    var choosing = pending && pub.accountChoice === "choose" && list(pub.accountOptions).length > 0;
    var editable = pending && O.canWrite() && editsHere(pub);
    // A launch or listing is edited field by field, which the chat can't: Edit opens the Console's editor instead.
    var elsewhere = pending && O.canWrite() && !editsHere(pub) ? editorLink(pub) : "";
    if (form.text === undefined || form.mode !== "edit") { form.text = str(c.text); form.title = c.title === undefined ? undefined : str(c.title); }
    var editing = editable && form.mode === "edit";
    var refs = {};
    function dirty() { return form.text !== str(c.text) || (c.title !== undefined && form.title !== str(c.title)); }
    var film = asksFilm(pub), saveYes = film ? FILM.saveYes : "Save and approve";
    function refresh() {
      if (refs.approve) refs.approve.lastChild.textContent = dirty() ? saveYes : approveLabel(pub, now);
      var b = budget(pub, form.text);
      if (refs.count && b) { refs.count.textContent = numberText(b.used) + " / " + numberText(b.limit) + " characters"; if (b.over) refs.count.setAttribute("data-bad", ""); else refs.count.removeAttribute("data-bad"); }
    }
    var view = { key: key, text: editing ? form.text : str(c.text), cut: !editing && shortened(pub), edit: editable ? {
      editing: editing, text: form.text, title: form.title,
      start: function () { openForm(pub, key, "edit"); },
      change: function (value) { form.text = value; refresh(); },
      changeTitle: function (value) { form.title = value; refresh(); }
    } : null };
    var b = budget(pub, form.text);
    var message = notes[key];
    var result = O.isObject(pub.result) ? pub.result : null;
    var stand = pending ? "" : standing(pub, now);

    var acts = null;
    if (pending) {
      var approve = h("button", { type: "button", class: "cb pri q-cush", busy: buttonKey(key, "approve"), onClick: function () {
        if (choosing && !form.account) { note(key, "Choose the account it goes out from.", "error"); O.render(); return; }
        if (editing && dirty()) {
          if (!form.text.trim()) { note(key, "Write the post first.", "error"); O.render(); return; }
          var args = Object.assign({ revision: pub.revision, text: form.text }, chosenAccount(pub, key));
          if (c.title !== undefined) args.title = form.title;
          write(pub, "approve", "edit_and_approve_publication", args);
        } else write(pub, "approve", "approve_publication", Object.assign({ revision: pub.revision }, scheduleArgs(pub), chosenAccount(pub, key)));
      } }, [icon("check", 16, 2.8), h("span", { text: editing && dirty() ? saveYes : approveLabel(pub, now) })]);
      refs.approve = approve;
      refs.undo = h("button", { type: "button", class: "qb", busy: buttonKey(key, "undo"), hidden: editing ? null : "hidden", onClick: function () {
        form.mode = null; O.render();
      } }, [icon("rotateCcw", 14, 2), "Undo changes"]);
      acts = h("div", { class: "ap-acts oma-write" }, [
        refs.undo,
        pub.rationale && !editing ? h("button", { type: "button", class: "qb", "aria-expanded": form.why ? "true" : "false", text: "Why this one?",
          onClick: function () { form.why = !form.why; O.render(); } }) : null,
        film ? h("button", { type: "button", class: "cb wh q-cush", busy: buttonKey(key, "ask-skip"), text: FILM.no, onClick: function () { form.why = undefined; openForm(pub, key, "skip"); } }) : null,
        editable && !editing ? h("button", { type: "button", class: "cb wh q-cush", busy: buttonKey(key, "edit"), onClick: function () { openForm(pub, key, "edit"); } },
          [icon("pencil", 15, 2), "Edit"]) : null,
        elsewhere ? h("button", { type: "button", class: "cb wh q-cush", opens: elsewhere },
          [icon("pencil", 15, 2), "Edit in Console", icon("arrowUpRight", 13, 2)]) : null,
        approve
      ]);
    }
    var options = list(pub.accountOptions);
    if (choosing && !form.account) form.account = "";
    return h("section", { class: "ap-d rb-review", "aria-label": pending ? "Waiting for your OK" : "Publication" }, [
      detailHead(mark(pub.platform, 22), place(pub), shapeLabel(pub), str(pub.campaignName), close),
      stand ? h("p", { class: "ap-standing", role: "status" }, [stand, result && result.url ? " " : null,
        result && result.url ? h("a", { href: "#", onClick: function (event) { event.preventDefault(); O.openLink(result.url); } },
          ["View it on " + platformName(pub.platform) + " ", icon("arrowUpRight", 13, 2)]) : null]) : null,
      notesFor(pub),
      editable && !editing ? h("p", { class: "ap-hint" }, [icon("pencil", 13, 2.4), "Click the text to correct it"]) : null,
      preview(pub, view),
      b ? h("div", { class: "nchecks", "aria-label": "Length" }, refs.count = h("span", { class: "nck", "data-bad": b.over ? "" : null,
        text: numberText(b.used) + " / " + numberText(b.limit) + " characters" })) : null,
      b && b.over ? h("p", { class: "ds-problem", role: "status", text: platformName(pub.platform) + " allows " + numberText(b.limit)
        + " characters and this is " + numberText(b.used) + ". Edit it down before you approve it, or the platform may refuse it." }) : null,
      form.why && pub.rationale ? h("p", { class: "why", text: str(pub.rationale) }) : null,
      choosing ? h("p", { class: "ap-account oma-write" }, [h("label", { text: "Post from" }),
        h("select", { class: "ds-input", "aria-label": "Post from", onChange: function (event) { form.account = event.target.value; } }, [
          h("option", { value: "", disabled: true, selected: !form.account, text: "Choose a connected account" })
        ].concat(options.map(function (option) {
          var label = [str(option.displayName), option.handle ? "@" + str(option.handle).replace(/^@/, "") : ""].filter(Boolean).join(" · ") || str(option.id);
          return h("option", { value: str(option.id), selected: form.account === str(option.id), text: label });
        }))),
        h("span", { text: "None of the connected accounts matches the brand, so choose the one it goes out from." })]) : null,
      film ? h("p", { class: "ap-note", text: pub.needsConnection ? FILM.connect : FILM.question }) : null,
      acts,
      timing(pub, key, now),
      form.mode === "skip" && pending ? skipPanel(pub, key) : null,
      statusLine(message),
      consoleButton(pub.consolePath)
    ]);
  }

  // ---- Needs you: a publication held on the owner (blockers.tsx PublicationBlocker).
  var NEXT_STEPS = {
    manual: "A person can still send it from the platform’s own app.",
    wait_for_message: "It can go out once the person sends a new message.",
    revise: "The platform refused the words or the media, so it needs a new version.",
    reconnect: "The account, its permissions or the app’s access need fixing in the campaign’s Tools.",
    add_badge: "Add the code below to your site, then press Try again now. OMA checks it is there before it submits."
  };
  // A directory's mail OMA didn't open (lib/directory-mail.ts): the owner says whether it is real, in Console.
  function mailWords(blocked) {
    var why = O.isObject(blocked.mail) ? str(blocked.mail.why) : "";
    var words = why === "fake" ? "This mail looks fake. OMA did not open it. If you look at it, don’t click anything in it."
      : why === "no_link" ? "OMA found no safe link in this mail. Open the mail and confirm the account yourself."
        : "OMA is not sure who sent it, so OMA did not open it.";
    return words + (why ? " From " + str(blocked.mail.from) + "." : "");
  }
  function mailLink(pub) {
    var mail = O.isObject(pub.blocked.mail) ? pub.blocked.mail : {};
    var inbox = str(mail.inbox) || str(account(pub).id);
    return mail.link ? h("p", { class: "q-p" }, [h("a", { href: "#", onClick: function (event) { event.preventDefault(); O.openLink(mail.link); } },
      ["See this mail in Gmail ", icon("arrowUpRight", 13, 2)])])
      : inbox ? h("p", { class: "q-p", text: "Look for it in " + inbox + ". Look in Spam too." }) : null;
  }
  function held(pub) {
    if (pub.skipped || pub.alreadyListed) return false;
    return Boolean(pub.needsInput || pub.needsPassword || pub.personStep || pub.blocked)
      || (pub.status === "failed" && O.isObject(pub.deliveryIssue) && !pub.deliveryIssue.dropped);
  }
  function issueTitle(pub) {
    var name = isSubmission(pub) ? platformName(pub.platform) : place(pub);
    var blocked = O.isObject(pub.blocked) ? pub.blocked : null;
    var word = shape(pub) === "post" ? "post" : "draft";
    if (pub.needsPassword) return name + " needs its password";
    if (pub.needsInput) return name + " has questions about your brand";
    if (pub.personStep) return name + " needs you in the publisher’s browser";
    if (blocked && blocked.nextStep === "sender_mismatch") {
      return O.isObject(blocked.mail) && blocked.mail.why === "no_link" ? "Please confirm your " + name + " account" : "Is this mail really from " + name + "?";
    }
    if (blocked && blocked.nextStep === "add_badge") return "Add the " + name + " badge to your site";
    if (blocked) return isSubmission(pub) ? "Couldn’t list on " + name + " yet" : "The " + word + " for " + name + " is blocked";
    return isSubmission(pub) ? "Couldn’t list on " + name : "The " + word + " for " + name + " didn’t go out";
  }
  function issuePanel(original) {
    var key = keyOf(original);
    var pub = current(original);
    var directory = platformName(pub.platform);
    var blocked = O.isObject(pub.blocked) ? pub.blocked : null, issue = O.isObject(pub.deliveryIssue) ? pub.deliveryIssue : null;
    var explain = pub.needsPassword ? "OMA can’t open the " + directory + " account it needs to finish the listing."
      : pub.needsInput ? "The " + directory + " form asks for details about your brand that nobody has given yet."
        : pub.personStep ? "The publisher is stuck on a check in its browser tab. Do that one step here and it carries on."
          : issue ? [str(issue.error), issue.nextStep && NEXT_STEPS[issue.nextStep]].filter(Boolean).join(" ")
            : blocked && blocked.nextStep === "sender_mismatch" ? mailWords(blocked)
              : blocked && blocked.nextStep === "add_badge" ? NEXT_STEPS.add_badge
                : plain(blocked ? blocked.error : pub.blockedReason);
    var now = Date.now();
    var fix = pub.needsPassword || pub.needsInput || pub.personStep || blocked;
    return h("section", { class: "ap-d rb-review", "data-type": "issue", "aria-label": "Needs you" }, [
      detailHead(mark(pub.platform, 22), isSubmission(pub) ? directory : place(pub), "Needs you", str(pub.campaignName)),
      h("h2", { class: "q-h", text: issueTitle(pub) }),
      explain ? h("div", { class: "ap-waiting" }, [h("b", { text: "WAITING ON YOU" }), h("p", { class: "q-p", text: explain }),
        blocked && blocked.nextStep === "sender_mismatch" ? mailLink(pub) : null]) : null,
      issue && !isSubmission(pub) && !blocked ? preview(pub, { key: key, text: str(content(pub).text), cut: shortened(pub), edit: null }) : null,
      timing(pub, key, now),
      formOf(key).mode === "skip" && pub.status === "pending_approval" ? skipPanel(pub, key) : null,
      statusLine(notes[key]),
      fix ? consoleButton(pub.consolePath, "Answer it in Console") : consoleButton(pub.consolePath),
      technical(["Publication " + str(pub.id) + ", revision " + str(pub.revision) + ", on " + directory,
        account(pub).id ? "Account " + str(account(pub).id) : "", issue ? "Platform said: " + str(issue.error) : "",
        issue && issue.nextStep ? "Next step: " + str(issue.nextStep) : "", blocked && blocked.digest ? "Blocked digest: " + str(blocked.digest) : ""])
    ]);
  }

  // ---- Needs you: a task stopped on a question (blockers.tsx TaskBlocker).
  var RETRY = "Try again from where the last run stopped.";
  function agentName(id) {
    var role = str(id).split("__").pop() || str(id);
    return role.split(/[-_]+/).filter(Boolean).map(function (word) { return word.charAt(0).toUpperCase() + word.slice(1); }).join(" ") || str(id);
  }
  function answerIcon(text) {
    if (/sign ?in|log ?in|password|key/i.test(text)) return "keyRound";
    if (/^I confirmed\b/i.test(text)) return "check";
    if (/\bupload|\bmyself\b/i.test(text)) return "upload";
    if (/connect|plug|install/i.test(text)) return "plug";
    if (/budget|raise|spend|\$|€|£|pay/i.test(text)) return "coins";
    if (/wait|later|until|tomorrow|next week|month/i.test(text)) return "calendarClock";
    if (/skip|drop|ignore/i.test(text)) return "skipForward";
    if (/^(no|don[’']t|stop|cancel)\b/i.test(text)) return "x";
    if (/^(yes|ok|approve|go ahead|continue|do it)\b/i.test(text)) return "check";
    return "arrowRight";
  }
  var TONES = ["lemon", "mint", "sand"];
  function taskPanel(task) {
    var key = "task/" + str(task.board) + "/" + str(task.id);
    var block = O.isObject(task.block) ? task.block : null;
    var stopped = task.stopped === true;
    var options = stopped || !block ? [] : list(block.options);
    var tools = stopped || !block || !task.campaign ? [] : list(block.tools);
    var agent = task.assignee ? agentName(task.assignee) : "the agent";
    var where = task.campaign ? str(task.campaign.name) : str(task.boardName);
    var done = answered[key];
    function answer(name, args) {
      if (!block) { note(key, "Refresh, then answer this task.", "error"); O.render(); return; }
      O.hold(key + "#" + name, O.callTool("answer_blocked_task", Object.assign({ board: task.board, task_id: task.id, block_event: block.event }, args)).then(function (result) {
        answered[key] = result.data && result.data.message ? result.data.message : "Sent.";
        notes[key] = null;
        O.render();
      }, function (error) { note(key, error.message, "error"); O.render(); }));
    }
    var names = tools.map(function (tool) { return str(tool.name); });
    var toolNames = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1] : names.join("");
    var toolsLink = task.campaign ? O.consoleLink("/campaigns/" + encodeURIComponent(str(task.campaign.id)) + "?view=tools"
      + (tools.length ? "&connect=" + encodeURIComponent(tools.map(function (tool) { return str(tool.id); }).join(",")) : "")) : "";
    var controls = done ? h("div", { class: "flash", role: "status" }, [icon("circleCheck", 18, 2.4), h("span", { text: done })]) : [
      tools.length ? h("div", { class: "ap-acts" }, [
        toolsLink ? h("button", { type: "button", class: "cb pri q-cush", opens: toolsLink },
          [icon("plug", 16, 2.6), tools.length > 2 ? "Connect in Tools" : "Connect " + toolNames]) : null,
        h("span", { class: "q-closes", text: "This closes by itself once " + toolNames + (tools.length === 1 ? " is" : " are") + " connected." })
      ]) : null,
      stopped ? h("div", { class: "ap-acts oma-write" }, [
        h("button", { type: "button", class: "cb pri q-cush", busy: key + "#retry", onClick: function () { answer("retry", { instructions: RETRY }); } },
          [icon("rotateCcw", 16, 2.6), "Try again"]),
        h("button", { type: "button", class: "cb wh q-cush", busy: key + "#close", text: "Close task", onClick: function () {
          O.hold(key + "#close", O.callTool("archive_kanban_task", { board: task.board, task_id: task.id }).then(function (result) {
            answered[key] = result.data && result.data.message ? result.data.message : "Closed “" + str(task.title) + "”.";
            O.render();
          }, function (error) { note(key, error.message, "error"); O.render(); }));
        } })
      ]) : null,
      options.length ? h("div", { class: "q-c oma-write", role: "group", "aria-label": "Answers the agent offered" }, options.map(function (option, index) {
        return h("button", { type: "button", class: "q-o", busy: key + "#option-" + index, onClick: function (event) {
          event.currentTarget.querySelector("em").textContent = "Sending…";
          answer("option-" + index, { option: index });
        } }, [
          h("span", { class: "qi", "data-tone": TONES[index % TONES.length] }, icon(answerIcon(str(option)), 22, 2)),
          h("strong", { text: str(option) }), h("em", { "data-spin": "", text: O.held(key + "#option-" + index) ? "Sending…" : "Choose this →" })
        ]);
      })) : null,
      askBox(stopped ? "Or tell " + agent + " what to do differently" : options.length || tools.length || list(block && block.questions).length
        ? "Or tell " + agent + " something else" : "How should " + agent + " unblock this?", key + "#send", function (text) {
        answer("send", { instructions: text });
      })
    ];
    var reason = str(task.reason);
    return h("section", { class: "ap-d rb-review", "data-type": "task", "aria-label": str(task.title) || "Blocked task" }, [
      detailHead(icon("circleAlert", 18, 2.4, "ap-alert"), stopped ? "Paused by OMA" : "Needs you", "", where),
      h("h2", { class: "q-h", text: str(task.title) || "Blocked task" }),
      h("div", { class: "ap-waiting" }, [h("b", { text: stopped ? "WHY IT STOPPED" : "WAITING ON YOU" }),
        prose(str(task.summary) || reason || str(task.title), "q-p"), task.details ? prose(task.details, "q-details") : null]),
      controls,
      statusLine(notes[key]),
      consoleButton(task.consolePath),
      technical(["Task " + str(task.board) + "/" + str(task.id), task.assignee ? "Assigned to " + str(task.assignee) : "",
        block ? "Open question: event " + str(block.event) + ", " + list(block.options).length + (list(block.options).length === 1 ? " answer" : " answers") + " offered"
          : "The open question couldn’t be read.",
        reason && reason !== str(task.summary) && !task.details ? "\n" + (stopped ? "Last error" : "Reason") + ":\n" + reason : ""])
    ]);
  }

  // ---- The board's card (components/post-shell.tsx, approvals/post-card.tsx).
  var STATE_WORDS = { approval: "Needs approval", blocked: "Blocked", ready: "Ready to post", linked: "" };
  var STATUS_WORDS = { approved: "Approved", publishing: "Going out", published: "Went out", failed: "Didn’t go out", skipped: "Skipped" };
  function cardState(item, pub) {
    if (item.linked) return "linked";
    if (pub.status === "approved" && pub.delivery === "person") return "ready";
    if (pub.status !== "pending_approval") return "linked";
    return pub.needsConnection ? "blocked" : "approval";
  }
  function firstSentence(text) { var m = /^[\s\S]+?[.!?](?=\s|$)/.exec(str(text).trim()); return m ? m[0] : str(text).trim(); }
  function approvesOnCard(pub, now) {
    var at = time(pub.scheduledAt);
    return pub.status === "pending_approval" && !held(pub) && !pub.needsConnection && pub.accountChoice !== "choose"
      && Boolean(str(content(pub).text).trim() || list(content(pub).media).length) && !(at !== null && at <= now && !asksFilm(pub));
  }
  function postCard(item) {
    var original = item.publication;
    var key = keyOf(original);
    if (opened[key]) return draftReview(original, function () { opened[key] = false; O.render(); });
    var pub = current(original);
    var now = Date.now();
    var state = cardState(item, pub);
    var c = content(pub);
    var status = state === "linked" ? STATUS_WORDS[str(pub.status)] || O.words(pub.status) : STATE_WORDS[state];
    var when = cardWhen(pub, now, false);
    var parts = str(c.text).split(THREAD);
    var film = asksFilm(pub);
    var noteText = film ? (state === "blocked" ? FILM.connect : FILM.question)
      : state === "blocked" ? "OMA can’t publish this yet. Connect " + platformName((pub.needsConnection && pub.needsConnection.platform) || pub.platform) + " so it can go out."
      : parts.length > 1 ? "Thread of " + parts.length + ". Only the first post is shown here." : pub.rationale ? firstSentence(pub.rationale) : "";
    var open = function () { opened[key] = true; notes[key] = null; O.render(); };
    var b = budget(pub, str(c.text));
    var direct = state === "approval" && approvesOnCard(pub, now) && !(b && b.over);
    var buttons = [];
    if (state === "approval") {
      // Words the chat edits in place open the review in edit mode; a launch or listing opens the Console's editor.
      var editor = editsHere(pub) ? null : editorLink(pub);
      if (film) buttons.push(h("button", { type: "button", class: "apx-soft oma-write", busy: buttonKey(key, "ask-skip"), text: FILM.no, onClick: function () { opened[key] = true; openForm(pub, key, "skip"); } }));
      else if (editsHere(pub)) buttons.push(h("button", { type: "button", class: "apx-soft oma-write", busy: buttonKey(key, "edit"), text: "Edit", onClick: function () { opened[key] = true; openForm(pub, key, "edit"); } }));
      else if (editor) buttons.push(h("button", { type: "button", class: "apx-soft oma-write", text: "Edit", opens: editor }));
      var approve = h("button", { type: "button", class: "apx-ink oma-write", busy: buttonKey(key, "approve"), text: film ? FILM.yes : "Approve", onClick: function () {
        if (direct) write(pub, "approve", "approve_publication", Object.assign({ revision: pub.revision }, scheduleArgs(pub)));
        else open();
      } });
      buttons.push(approve);
    } else if (state === "ready") buttons.push(h("button", { type: "button", class: "apx-ink", text: "Post it", onClick: open }));
    else if (state === "blocked") buttons.push(h("button", { type: "button", class: "apx-ink", text: "Connect", onClick: open }));
    else buttons.push(h("button", { type: "button", class: "apx-soft", text: "Open", onClick: open }));
    var message = notes[key];
    var card = h("article", { class: "apx-card", "data-state": state, tabindex: "0", "aria-label": platformName(pub.platform) + " · " + place(pub) + (status ? " · " + status : ""),
      onClick: function (event) { if (!event.target.closest("a, button, input, textarea, select, label, form")) open(); },
      onKeydown: function (event) { if ((event.key === "Enter" || event.key === " ") && event.target === card) { event.preventDefault(); open(); } } }, [
      h("header", { class: "apx-meta" }, [mark(pub.platform, 14), h("strong", { text: platformName(pub.platform) }),
        h("i", { class: "apx-dot", "data-tint": campaignTone(campaignOf(pub), pub.campaignName), "aria-hidden": "true" }),
        h("span", { class: "apx-where", text: str(pub.campaignName) || place(pub) }),
        status ? h("span", { class: "apx-status", "data-state": state }, [h("i", { "aria-hidden": "true" }), status]) : null]),
      h("div", { class: "apx-rule", "aria-hidden": "true" }),
      h("div", { class: "apx-preview" }, preview(Object.assign({}, pub, { content: Object.assign({}, c, { text: parts[0] }) }),
        { key: key, text: parts[0], cut: parts.length === 1 && shortened(pub), edit: null })),
      noteText ? h("p", { class: "apx-note", "data-tone": state === "blocked" ? "red" : null },
        [state === "blocked" ? icon("circleAlert", 14, 2) : icon("badgeCheck", 14, 1.8), h("span", { text: noteText })]) : null,
      h("footer", { class: "apx-foot" }, [when[0] ? icon("clock", 13, 1.8) : null, when[0] ? h("span", { "data-late": when[1] ? "" : null, text: when[0] }) : null,
        h("span", { class: "apx-buttons" }, buttons)]),
      message && message.tone === "error" ? h("p", { class: "ds-problem", role: "alert", text: message.text }) : null,
      message && message.tone !== "error" ? h("p", { class: "apx-said", role: "status", text: message.text }) : null
    ]);
    return card;
  }

  // ---- The queue (approvals/approval-queue.tsx).
  function isDraftRow(item) { return O.isObject(item) && item.type !== "task" && O.isObject(item.publication); }
  function blockerRow(item) {
    if (!O.isObject(item)) return null;
    if (item.type === "task" && O.isObject(item.task)) return taskPanel(item.task);
    if (!O.isObject(item.publication)) return null;
    return item.type === "draft" ? postCard(item) : issuePanel(item.publication);
  }
  function queue(data) {
    var drafts = list(data.toApprove).filter(isDraftRow), blockers = list(data.needsYou).filter(O.isObject);
    var approval = drafts.filter(function (item) { return !item.publication.needsConnection; });
    var blockedDrafts = drafts.filter(function (item) { return item.publication.needsConnection; });
    var more = O.num(data.moreBlockedTasks) || 0;
    var rows = { all: approval.concat(blockedDrafts, blockers), approval: approval, blocked: blockedDrafts.concat(blockers) };
    var counts = { all: rows.all.length + more, approval: approval.length, blocked: rows.blocked.length + more };
    var problems = [data.error, data.blockedTasksError].concat(list(data.campaigns).filter(function (group) { return O.isObject(group) && (group.error || group.unreadable); })
      .map(function (group) { return str(group.name) + ": " + (group.error ? str(group.error) : group.unreadable + (group.unreadable === 1 ? " draft has" : " drafts have") + " data OMA couldn’t read."); }))
      .filter(Boolean);
    var hasAny = drafts.length + blockers.length > 0;
    var shown = rows[page.tab] || rows.all;
    var campaignCount = list(data.campaigns).length;
    return h("div", { class: "omaw apx-page" }, [
      h("header", { class: "apx-head" }, h("div", { class: "apx-title" }, [h("h1", {}, [icon(hasAny ? "railApprovals" : "circleCheck", 22, 1.6), "Approvals"]),
        h("p", { text: "See each post the way it will look on its platform, then approve it." })])),
      problems.map(function (text) { return h("p", { role: "alert", class: "ds-problem", text: text }); }),
      hasAny ? [
        h("div", { class: "apx-toolbar" }, h("div", { class: "apx-tabs", role: "tablist", "aria-label": "Filter posts" }, [["all", "All"], ["approval", "Needs approval"], ["blocked", "Blocked"]].map(function (tab) {
          return h("button", { type: "button", role: "tab", "aria-selected": page.tab === tab[0] ? "true" : "false", "data-empty": counts[tab[0]] === 0 ? "" : null,
            text: tab[1] + " " + counts[tab[0]], onClick: function () { page.tab = tab[0]; O.render(); } });
        }))),
        shown.length ? h("div", { class: "apx-grid", role: "tabpanel" }, shown.map(function (item) { return isDraftRow(item) && item.type !== "issue" ? postCard(item) : blockerRow(item); }))
          : h("p", { class: "apx-none", text: page.tab === "blocked" ? "Nothing is blocked. When OMA can’t finish something without you, it shows up here."
            : "No posts waiting. New drafts show up here as soon as the agents write them." }),
        page.tab !== "approval" && more > 0 ? h("p", { class: "apx-hint", text: more + " more " + (more === 1 ? "task needs" : "tasks need") + " you. Answer these first and the rest show up here." }) : null
      ] : problems.length ? null : h("div", { class: "cu-sea", role: "status" }, [h("strong", { text: "All caught up" }),
        h("span", { text: "Nothing needs you" + (campaignCount > 1 ? " across your " + campaignCount + " campaigns" : "") + ". New drafts and questions show up here as soon as the agents have them." })])
    ]);
  }

  O.start("publication", function (view) {
    folds = [];
    setTimeout(measureFolds, 0);
    var data = view.data;
    if (!O.isObject(data)) return h("p", { class: "omaw apx-none", text: "Nothing to show." });
    if (Array.isArray(data.toApprove) || Array.isArray(data.needsYou)) return queue(data);
    if (data.id && O.isObject(data.content)) {
      var pub = current(data);
      return h("div", { class: "omaw" }, held(pub) ? issuePanel(data) : draftReview(data));
    }
    return h("p", { class: "omaw apx-none", text: "Nothing to show." });
  });
})();
`,
  css: widgetCss,
};
