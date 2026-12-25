/**
 * Publication calendar: `read_publication_calendar` as Console's Calendar week board (calendar-view.tsx, calendar.css):
 * seven day columns on a 112px hour grid, cards by status and campaign colour, the "No time on the board" list, and the
 * card's popover (calendar-popover.tsx), whose release-time field reschedules through `schedule_publication`.
 */

import { filmQuestion, filmWhen } from "../../../../launch-film";
import type { WidgetSource } from "./types";

export const calendarWidget: WidgetSource = {
  title: "OMA publication calendar",
  description: "Every campaign's publications on a week board, with week navigation and rescheduling.",
  css: `
#app { gap: 0; }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.cal-page {
  --cal-gutter: 63px;
  --cal-ink-button: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%);
  display: flex; flex-direction: column; min-width: 0; color: #191919; font-family: var(--font-sans);
}
.cal-page [data-tint="mint"] { --harbor-row: #dcf1e1; --harbor-dot: #7dbe8e; --harbor-ink: #2f6e43; }
.cal-page [data-tint="sky"] { --harbor-row: #cdebf2; --harbor-dot: #7fc4d4; --harbor-ink: #1f6577; }
.cal-page [data-tint="lemon"] { --harbor-row: #faeaa8; --harbor-dot: #e2bb4f; --harbor-ink: #7a5800; }
.cal-page [data-tint="peach"] { --harbor-row: #fcdccd; --harbor-dot: #e99b7c; --harbor-ink: #8f4a2e; }
.cal-page [data-tint="lilac"] { --harbor-row: #e4def9; --harbor-dot: #9a8ad8; --harbor-ink: #4f3f99; }
.cal-page [data-tint="coral"] { --harbor-row: #fcdcd4; --harbor-dot: #e48877; --harbor-ink: #8f3a2c; }
.cal-page [data-tint="pink"] { --harbor-row: #f9dce4; --harbor-dot: #d98aa1; --harbor-ink: #8f3a55; }
.cal-page [data-tint="beige"] { --harbor-row: #ebe6dc; --harbor-dot: #aea28c; --harbor-ink: #5f5546; }

/* Header: the page's title, and the week picker as the mini month's head. */
.cal-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.cal-head > div { display: flex; flex: 1 1 240px; flex-direction: column; gap: 4px; min-width: 0; }
.cal-head h1 {
  display: flex; align-items: center; gap: 8px; margin: 0; color: #1f1f1f; font-size: 22px; font-weight: 500;
  letter-spacing: -0.015em; line-height: normal;
}
.cal-head h1 svg { width: 22px; height: 22px; }
.cal-head p { margin: 0; color: #6e6e74; font-size: 14px; font-weight: 400; line-height: 20px; text-wrap: pretty; }
.cal-week { display: flex; flex: none; align-items: center; gap: 8px; }
.cal-mini-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; height: 36px; padding: 0 12px; border-radius: 12px;
  background: #fff; border: 1px solid #e3e2de;
}
.cal-mini-head strong { min-width: 116px; color: #111827; font-size: 14px; font-weight: 500; line-height: normal; text-align: center; white-space: nowrap; }
.cal-page .cal-mini-head button {
  display: grid; place-items: center; width: 16px; height: 16px; padding: 0; border: 0; border-radius: 4px;
  background: none; color: #6e6e74; cursor: pointer;
}
.cal-mini-head button svg { width: 16px; height: 16px; }
.cal-page .cal-mini-head button:hover:not(:disabled) { background: none; color: #191919; }
.cal-week .cal-btn { flex: none; height: 36px; padding: 0 14px; border-radius: 11px; }

/* Status counts, as the sidebar's Status filter, in a row. */
.cal-status-list {
  display: flex; flex-wrap: wrap; gap: 10px; margin: 0 0 14px; padding: 0; list-style: none;
}
.cal-status-list label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.cal-status-list label > span:not(.cal-check) { color: #1a1a1a; font-size: 13px; font-weight: 500; line-height: normal; }
.cal-count { padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; line-height: normal; }
.cal-count[data-status="blocker"] { background: #fde4e4; color: #c4272d; }
.cal-count[data-status="approval"] { background: #e6efff; color: #1d4ed8; }
.cal-count[data-status="published"] { background: #e3f4e8; color: #2d6e41; }
.cal-count[data-status="planning"] { background: #f0efeb; color: #66666b; }
.cal-count[data-status="scheduled"] { background: #eef1f4; color: #45515c; }
.cal-marker { flex: none; width: 8px; height: 8px; border-radius: 999px; background: var(--cal-status); }
.cal-dot-planning { flex: none; width: 9px; height: 9px; }
.cal-marker[data-status="blocker"], .cal-pop-status[data-status="blocker"] { --cal-status: #e5484d; }
.cal-marker[data-status="approval"], .cal-pop-status[data-status="approval"] { --cal-status: #2563eb; }
.cal-marker[data-status="published"], .cal-pop-status[data-status="published"] { --cal-status: #3f9a5c; }
.cal-marker[data-status="scheduled"], .cal-pop-status[data-status="scheduled"] { --cal-status: #8a96a3; }
.cal-check {
  position: relative; display: grid; flex: none; place-items: center; width: 14px; height: 14px; border: 0.7px solid #d4d2cc;
  border-radius: 4.2px; background: #fff; box-shadow: 0 0.7px 1.4px #00000014;
}
.cal-check[data-on] {
  border-color: #8fd3ab; background: linear-gradient(180deg, #bfecd2, #9fdfba);
  box-shadow: 0 0.7px 1.4px #00000014, inset 0 -0.7px 1.4px #00000014, inset 0 0.7px 0.7px #ffffffb3;
}
.cal-check svg { width: 9.8px; height: 9.8px; color: #2f6b45; }
.cal-status-list label:has(input:focus-visible) .cal-check { outline: 2px solid #2563eb; outline-offset: 2px; }
.cal-note { margin: 0 0 6px; color: #6e6e74; font-size: 13px; line-height: 1.45; }
.cal-note.error { color: #a33a1a; font-weight: 700; }
.cal-note + .cal-main { margin-top: 8px; }

/* Week board: below its columns' smallest width it scrolls sideways inside itself. */
.cal-main { position: relative; display: flex; flex-direction: column; min-width: 0; }
.cal-board {
  position: relative; display: flex; flex-direction: column; height: 440px; overflow: hidden; border: 1px solid #e3e2de;
  border-radius: 16px; background: #fff;
}
.cal-board-scroll { display: flex; flex-direction: column; height: 100%; overflow-x: auto; overflow-y: hidden; }
.cal-board-head, .cal-board-body { min-width: calc(var(--cal-gutter) + 7 * var(--cal-min-column, 0px)); }
.cal-board::after {
  content: ""; position: absolute; inset: 0; z-index: 5; border-radius: inherit; box-shadow: inset 0 3px 4px #ffffffe6; pointer-events: none;
}
.cal-board-head {
  display: grid; flex: none; grid-template-columns: var(--cal-gutter) repeat(7, minmax(0, 1fr)); height: 72px; border-bottom: 1px solid #edeeef;
}
.cal-zone {
  padding: 23px 10px 0; color: #6e6e74; font-size: 10px; font-weight: 600; letter-spacing: 0.06em; line-height: 13px; text-align: center;
}
.cal-day { display: flex; flex-direction: column; align-items: center; gap: 4px; padding-top: 6px; min-width: 0; }
.cal-day[data-today] { background: #fff7edb3; }
.cal-day > span:first-child { color: #6e6e74; font-size: 10px; font-weight: 600; letter-spacing: 0.08em; line-height: normal; }
.cal-day[data-today] > span:first-child { color: #a05a10; }
.cal-day strong { color: #191919; font-size: 18px; font-weight: 600; line-height: normal; }
.cal-day-tag { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px 2px 6px; border-radius: 999px; font-size: 10px; font-weight: 600; line-height: normal; }
.cal-day-tag[data-tag="ready"] { background: #e3f5e8; color: #2f6e43; }
.cal-day-tag[data-tag="ready"] i { width: 6px; height: 6px; border-radius: 999px; background: #3f9a5c; }
.cal-day-tag[data-tag="planning"] { background: #f0efeb; color: #66666b; }
.cal-day-tag[data-tag="planning"] svg { width: 8px; height: 8px; }
.cal-board-body { position: relative; flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.cal-grid { --cal-column: calc((100% - var(--cal-gutter)) / 7); position: relative; }
.cal-today-tint, .cal-planning-tint, .cal-column-line {
  position: absolute; top: 0; bottom: 0; left: calc(var(--cal-gutter) + var(--column) * var(--cal-column));
}
.cal-today-tint { width: var(--cal-column); background: #fff7edb3; }
.cal-planning-tint { width: var(--cal-column); background: #faf9f7; }
.cal-column-line { width: 1px; background: #f2f1ee; }
.cal-hour-line, .cal-half-line { position: absolute; left: var(--cal-gutter); right: 0; height: 1px; }
.cal-hour-line { background: #efeeea; }
.cal-half-line { background: #f6f5f2; }
.cal-hour { position: absolute; left: 0; width: calc(var(--cal-gutter) - 14px); color: #6e6e74; font-size: 12px; font-weight: 500; line-height: 15px; text-align: right; white-space: nowrap; }
.cal-now { position: absolute; left: var(--cal-gutter); right: 0; z-index: 2; height: 1.5px; background: #f00276e6; pointer-events: none; }
.cal-now i { position: absolute; top: -3.25px; left: -4px; width: 8px; height: 8px; border-radius: 999px; background: #f00276; }
.cal-now-label {
  position: absolute; top: -8px; left: -44px; padding: 2px 6px; border-radius: 999px; background: #d90069; color: #fff;
  font-size: 10px; font-weight: 700; line-height: 12px; box-shadow: 0 0 0 3px #fff;
}
.cal-veil { position: absolute; inset: 0; z-index: 3; background: #ffffff52; }

/* Cards */
.cal-page button.cal-card {
  position: absolute; left: calc(var(--cal-gutter) + var(--column) * var(--cal-column) + 4px); z-index: 1;
  display: flex; flex-direction: column; align-items: flex-start; gap: 5px; width: calc(var(--cal-column) - 8px); min-height: 78px;
  padding: 8px 8px 8px 10px; overflow: hidden; border: 1.5px solid #d1d9eb; border-radius: 12px; background: #fff; color: #191919;
  font: inherit; text-align: left; cursor: pointer; transition: box-shadow 0.15s ease;
}
.cal-page button.cal-card[data-status="approval"] { border: 1.5px dashed #2563eb80; }
.cal-page .cal-grid button.cal-card[data-status="approval"] { gap: 3px; padding-block: 6px; }
.cal-page button.cal-card[data-status="blocker"] { border: 1.5px dashed #e5484d80; }
.cal-page button.cal-card[data-status="published"] { border: 1.5px solid #3f9a5c80; box-shadow: inset 0 2px 3px #ffffffcc, inset 0 -1px 3px #8c85781a; }
.cal-page button.cal-card[data-status="planning"] { gap: 6px; border: 1px dashed #cfccc5; background: #f6f5f2; }
.cal-page button.cal-card:hover:not(:disabled) { background: #fff; box-shadow: 0 6px 16px #1f4d7314, 0 1px 2px #1b1b220f; }
.cal-page button.cal-card[data-status="planning"]:hover:not(:disabled) { background: #f6f5f2; }
.cal-page button.cal-card[data-open], .cal-page button.cal-card[data-open]:hover:not(:disabled) {
  z-index: 4; background: #fff;
  box-shadow: 0 20px 40px #1f4d731f, 0 10px 24px #1b1b221a, 0 1px 2px #1b1b220f, inset 0 2px 3px #ffffffcc, inset 0 -1px 3px #8c85781a;
}
.cal-page button.cal-card:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
.cal-tag { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; min-width: 0; }
.cal-tag svg { flex: none; width: 14px; height: 14px; }
.cal-tag i { flex: none; width: 7px; height: 7px; border-radius: 999px; background: var(--harbor-dot, #aea28c); }
.cal-tag b {
  overflow: hidden; color: var(--harbor-ink, #5f5546); font-size: 10px; font-weight: 600; letter-spacing: 0.08em; line-height: normal;
  text-overflow: ellipsis; text-transform: uppercase; white-space: nowrap;
}
.cal-tag[data-plain] { width: 100%; }
.cal-tag[data-plain] b { flex: 1 0 0; color: #6e6e74; font-size: 10.5px; font-weight: 600; letter-spacing: 0; text-transform: none; }
.cal-card-title {
  display: -webkit-box; width: 100%; overflow: hidden; color: #191919; font-size: 13px; font-weight: 600; line-height: 16px;
  text-overflow: ellipsis; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3;
}
.cal-card-time { display: inline-flex; align-items: center; gap: 4px; color: #6e6e74; font-size: 11px; font-weight: 600; line-height: normal; }
.cal-card[data-status="blocker"] .cal-card-time { color: #c4272d; }
.cal-card[data-status="published"] .cal-card-time { color: #2d6e41; }
.cal-card-time svg { width: 12px; height: 12px; }
.cal-card-where { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
.cal-card-where svg { flex: none; width: 16px; height: 16px; }
.cal-card-where strong { overflow: hidden; color: #4c4c4c; font-size: 13px; font-weight: 600; line-height: normal; text-overflow: ellipsis; white-space: nowrap; }

/* What has no time on the board */
.cal-loose { margin-top: 24px; }
.cal-loose h2 { display: flex; align-items: center; gap: 8px; margin: 0; color: #1a1a1a; font-size: 14px; font-weight: 600; }
.cal-loose h2 b { padding: 1px 7px; border-radius: 999px; background: #f0efeb; color: #66666b; font-size: 11px; font-weight: 700; }
.cal-loose > p { max-width: 70ch; margin: 6px 0 12px; color: #6e6e74; font-size: 13px; line-height: 1.45; }
.cal-loose ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.cal-page .cal-loose button.cal-card { position: relative; left: auto; width: 100%; height: 100%; }

/* Popover */
.cal-pop {
  position: absolute; z-index: 60; display: flex; flex-direction: column; gap: 14px; width: 320px; max-width: 100%; padding: 16px 18px;
  border: 1px solid #e3e2de; border-radius: 16px; background: #fff; box-shadow: 0 16px 40px -4px #1f4d7324, 0 2px 4px #1b1b220f;
  color: #1a1a1a; visibility: hidden; outline: none;
}
.cal-pop[data-placed] { visibility: visible; }
.cal-page:has(.cal-pop) { padding-bottom: 20px; }
.cal-pop-pointer {
  position: absolute; top: calc(var(--pointer, 20px) - 6px); display: none; width: 12px; height: 12px; border: 1px solid #e3e2de; background: #fff;
  transform: rotate(45deg);
}
.cal-pop[data-side] .cal-pop-pointer { display: block; }
.cal-pop[data-side="right"] .cal-pop-pointer { left: -7px; border-top-color: transparent; border-right-color: transparent; }
.cal-pop[data-side="left"] .cal-pop-pointer { right: -7px; border-bottom-color: transparent; border-left-color: transparent; }
.cal-pop-top { display: flex; align-items: center; gap: 6px; }
.cal-pop-top .cal-tag[data-plain] { width: auto; max-width: 102px; }
.cal-pop-status { display: inline-flex; flex: none; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 8px; font-size: 11px; font-weight: 600; line-height: normal; }
.cal-pop-status i { width: 6px; height: 6px; border-radius: 999px; background: var(--cal-status, #8a96a3); }
.cal-pop-status svg { width: 8px; height: 8px; }
.cal-pop-status[data-status="blocker"] { background: #fde4e4; color: #c4272d; }
.cal-pop-status[data-status="approval"] { background: #e6efff; color: #1d4ed8; }
.cal-pop-status[data-status="published"] { background: #e3f4e8; color: #2d6e41; }
.cal-pop-status[data-status="planning"] { background: #f0efeb; color: #66666b; }
.cal-pop-status[data-status="scheduled"] { background: #eef1f4; color: #45515c; }
.cal-pop-spacer { flex: 1 0 0; }
.cal-page button.cal-icon-btn {
  display: grid; flex: none; place-items: center; width: 24px; height: 24px; margin: -4px; padding: 0; border: 0; border-radius: 6px;
  background: none; color: #6e6e74; cursor: pointer;
}
.cal-menu + .cal-icon-btn { margin-left: 4px; }
.cal-icon-btn svg { width: 16px; height: 16px; }
.cal-page button.cal-icon-btn:hover:not(:disabled) { background: #f4f2ee; color: #1a1a1a; }
.cal-menu { position: relative; display: inline-flex; }
.cal-menu-list {
  position: absolute; top: 26px; right: -4px; z-index: 2; display: flex; flex-direction: column; min-width: 190px; padding: 6px;
  border: 1px solid #e3e2de; border-radius: 12px; background: #fff; box-shadow: 0 12px 28px #1f4d731f, 0 1px 2px #1b1b220f;
}
.cal-page .cal-menu-list > button {
  display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: 8px; background: none;
  color: #1a1a1a; font: inherit; font-size: 13px; font-weight: 500; line-height: normal; text-align: left; cursor: pointer; box-shadow: none;
}
.cal-page .cal-menu-list > button:hover:not(:disabled) { background: #f6f5f2; }
.cal-pop h2 { margin: 0; color: #1a1a1a; font-size: 17px; font-weight: 600; line-height: normal; overflow-wrap: anywhere; }
.cal-pop-details { display: flex; flex-direction: column; gap: 10px; }
.cal-schedule { display: flex; flex-direction: column; gap: 8px; }
.cal-field {
  display: flex; align-items: center; gap: 8px; height: 34px; margin: 0; padding: 0 14px; border-radius: 12px; background: #f6f5f2;
  color: #14232e; font-size: 13px; font-weight: 400; line-height: normal;
}
.cal-field > svg { flex: none; width: 16px; height: 16px; color: #6e6e74; }
.cal-field > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cal-field[data-editable] { position: relative; border: 1px solid #d1d9eb; background: #fff; cursor: pointer; }
.cal-field[data-editable]:focus-within { border-color: #c9c6bf; }
.cal-page .cal-field input {
  position: absolute; inset: 0; width: 100%; height: 100%; min-width: 0; max-width: none; padding: 0; border: 0; opacity: 0; cursor: pointer;
}
.cal-field input::-webkit-calendar-picker-indicator { position: absolute; inset: 0; width: auto; height: auto; cursor: pointer; }
.cal-pop-where { display: flex; align-items: center; gap: 10px; }
.cal-pop-where svg { flex: none; width: 16px; height: 16px; }
.cal-pop-where span { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.cal-pop-where strong { color: #1a1a1a; font-size: 13px; font-weight: 500; line-height: normal; }
.cal-pop-where small { overflow: hidden; color: #6e6e73; font-size: 11px; font-weight: 400; line-height: normal; text-overflow: ellipsis; white-space: nowrap; }
.cal-pop-waiting { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid #e5484d4d; border-radius: 12px; background: #fdeeee; }
.cal-pop-waiting b { color: #c4272d; font-size: 10px; font-weight: 700; line-height: normal; }
.cal-pop-waiting strong { color: #1a1a1a; font-size: 14px; font-weight: 600; line-height: normal; }
.cal-pop-waiting p { margin: 0; color: #5a5a5f; font-size: 12px; line-height: 17px; }
.cal-pop-ask {
  display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border: 1px solid #e3e2de; border-radius: 12px;
  background: #fff; box-shadow: inset 0 1px 2px #8c85781a;
}
.cal-pop-ask:focus-within { border-color: #c9c6bf; }
.cal-page .cal-pop-ask input {
  flex: 1 0 0; min-width: 0; padding: 0; border: 0; background: none; color: #1a1a1a; font: inherit; font-size: 14px; outline: none;
}
.cal-pop-ask input::placeholder { color: #75726a; }
.cal-page .cal-pop-ask button {
  display: grid; flex: none; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px;
  background: var(--cal-ink-button); color: #fff; box-shadow: 0 3px 8px #1f334038; cursor: pointer;
}
.cal-page .cal-pop-ask button:hover:not(:disabled) { background: var(--cal-ink-button); filter: brightness(1.15); }
.cal-pop-ask button svg { width: 14px; height: 14px; }
.cal-pop-knows { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px dashed #cfccc5; border-radius: 12px; background: #f6f5f2; }
.cal-pop-knows b { color: #66666b; font-size: 10px; font-weight: 700; line-height: normal; }
.cal-pop-knows p { display: flex; gap: 8px; margin: 0; font-size: 12px; line-height: normal; }
.cal-pop-knows p span { flex: none; width: 76px; color: #66666b; font-weight: 400; }
.cal-pop-knows p strong { min-width: 0; color: #1a1a1a; font-weight: 500; overflow-wrap: anywhere; }
.cal-pop-knows p[data-unknown] strong { color: #66666b; }
.cal-pop-preview { display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 12px; background: #f6f5f2; }
.cal-pop-author { display: flex; align-items: center; gap: 8px; }
.cal-pop-author > span:first-child {
  display: grid; flex: none; place-items: center; width: 26px; height: 26px; border-radius: 6px; background: #17171c; color: #fff; font-size: 12px; font-weight: 700;
}
.cal-pop-author > span:nth-child(2) { display: flex; flex: 1 0 0; flex-direction: column; min-width: 0; }
.cal-pop-author strong { color: #1a1a1a; font-size: 12px; font-weight: 600; line-height: normal; }
.cal-pop-author small { color: #66666b; font-size: 10px; font-weight: 400; line-height: normal; }
.cal-pop-author svg { flex: none; width: 14px; height: 14px; }
.cal-pop-preview > p {
  display: -webkit-box; margin: 0; overflow: hidden; color: #4d4d4d; font-size: 12px; line-height: 17px; white-space: pre-line;
  -webkit-box-orient: vertical; -webkit-line-clamp: 7;
}
.cal-pop-preview > small { color: #66666b; font-size: 11px; }
.cal-pop-note { margin: 0; color: #6e6e73; font-size: 12px; line-height: 17px; }
.cal-pop-note b { font-weight: 600; }
.cal-pop .ds-problem { margin: 0; color: #a33a1a; font-size: 13.5px; font-weight: 700; line-height: 1.45; }
.cal-pop-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cal-page button.cal-btn {
  display: inline-flex; flex: 1 0 0; align-items: center; justify-content: center; gap: 6px; min-width: max-content; padding: 9px 14px;
  border: 1px solid #e3e2de; border-radius: 11px; background: #fff; color: #1a1a1a; font: inherit; font-size: 13px;
  font-weight: 600; line-height: normal; text-decoration: none; white-space: nowrap; cursor: pointer; box-shadow: none;
}
.cal-btn svg { flex: none; width: 14px; height: 14px; }
.cal-page button.cal-btn:hover:not(:disabled) { background: #f6f5f2; }
.cal-page button.cal-btn[data-tone="ink"] { border: 0; background: var(--cal-ink-button); color: #fff; box-shadow: 0 3px 8px #1f334038; }
.cal-page button.cal-btn[data-tone="ink"]:hover:not(:disabled) { background: var(--cal-ink-button); filter: brightness(1.15); }
.cal-page button.cal-btn:disabled { cursor: default; opacity: 0.5; }

/* A chat's column is narrower than the Console's page: tighter cards, so a day still shows its campaign, words and status. */
@media (max-width: 860px) {
  .cal-page { --cal-gutter: 52px; --cal-min-column: 88px; }
  .cal-hour { width: calc(var(--cal-gutter) - 8px); }
  .cal-grid .cal-card-title { font-size: 12px; line-height: 15px; }
  .cal-page .cal-grid button.cal-card { left: calc(var(--cal-gutter) + var(--column) * var(--cal-column) + 3px); width: calc(var(--cal-column) - 5px); padding-inline: 7px 6px; }
  .cal-grid .cal-card-time { gap: 3px; }
  .cal-grid .cal-tag:not([data-plain]) i { display: none; }
  .cal-grid .cal-tag:not([data-plain]) b { letter-spacing: 0.04em; }
  .cal-grid .cal-card-where { flex-direction: column; align-items: flex-start; gap: 3px; }
  .cal-grid .cal-card-where strong { max-width: 100%; font-size: 12px; }
}
@media (max-width: 719px) { .cal-pop[data-side] .cal-pop-pointer { display: none; } }
@media (max-width: 520px) {
  .cal-week { width: 100%; }
  .cal-mini-head { flex: 1; }
  .cal-pop { width: 100%; }
}
`,
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var args = null, status = null;
  // The open card's popover, its time field, its answers, and the board's own state.
  var openKey = null, menuOpen = false, unblock = "", edits = {}, notes = {}, saving = {};
  var off = {}, board = { week: "", top: null, left: 0 };
  var HOUR = 112, TOP = 22, DAY = 86400000;

  // ---- Icons, from the Console's OmaIcon set.
  var ICONS = {
    railCalendar: [22, [
      ["M14.6669 1.83333V5.49999M7.33356 1.83333V5.49999", 1.375],
      ["M11.9167 3.66667H10.0833C6.62636 3.66667 4.89789 3.66667 3.82394 4.74061C2.75 5.81456 2.75 7.54304 2.75 11V12.8333C2.75 16.2903 2.75 18.0188 3.82394 19.0927C4.89789 20.1667 6.62636 20.1667 10.0833 20.1667H11.9167C15.3736 20.1667 17.1022 20.1667 18.176 19.0927C19.25 18.0188 19.25 16.2903 19.25 12.8333V11C19.25 7.54304 19.25 5.81456 18.176 4.74061C17.1022 3.66667 15.3736 3.66667 11.9167 3.66667Z", 1.375],
      ["M2.75 9.16667H19.25", 1.375],
      ["M11.1155 12.8333H11.001M11.1155 16.5H11.001M6.98981 12.8333H6.87522M6.98981 16.5H6.87522M15.2398 12.8333H15.1252M11.2301 12.8333C11.2301 12.9599 11.1275 13.0625 11.001 13.0625C10.8745 13.0625 10.7718 12.9599 10.7718 12.8333C10.7718 12.7067 10.8745 12.6042 11.001 12.6042C11.1275 12.6042 11.2301 12.7067 11.2301 12.8333ZM11.2301 16.5C11.2301 16.6266 11.1275 16.7292 11.001 16.7292C10.8745 16.7292 10.7718 16.6266 10.7718 16.5C10.7718 16.3734 10.8745 16.2708 11.001 16.2708C11.1275 16.2708 11.2301 16.3734 11.2301 16.5ZM7.10439 12.8333C7.10439 12.9599 7.00179 13.0625 6.87522 13.0625C6.74866 13.0625 6.64606 12.9599 6.64606 12.8333C6.64606 12.7067 6.74866 12.6042 6.87522 12.6042C7.00179 12.6042 7.10439 12.7067 7.10439 12.8333ZM7.10439 16.5C7.10439 16.6266 7.00179 16.7292 6.87522 16.7292C6.74866 16.7292 6.64606 16.6266 6.64606 16.5C6.64606 16.3734 6.74866 16.2708 6.87522 16.2708C7.00179 16.2708 7.10439 16.3734 7.10439 16.5ZM15.3544 12.8333C15.3544 12.9599 15.2518 13.0625 15.1252 13.0625C14.9986 13.0625 14.8961 12.9599 14.8961 12.8333C14.8961 12.7067 14.9986 12.6042 15.1252 12.6042C15.2518 12.6042 15.3544 12.7067 15.3544 12.8333Z", 1.375]
    ]],
    chevL: [16, [["M10 4L6 8L10 12", 1.6]]],
    chevR: [16, [["M6 4L10 8L6 12", 1.6]]],
    close16: [16, [["M4 4L12 12M12 4L4 12", 1.6]]],
    calendar16: [16, [
      ["M4.5 3.5H11.5C12.6046 3.5 13.5 4.39543 13.5 5.5V11.5C13.5 12.6046 12.6046 13.5 11.5 13.5H4.5C3.39543 13.5 2.5 12.6046 2.5 11.5V5.5C2.5 4.39543 3.39543 3.5 4.5 3.5Z", 1.4],
      ["M2.5 6.5H13.5M5.5 2V5M10.5 2V5", 1.4]
    ]],
    check14: [14, [["M3 7.2L5.6 9.8L11 4.4", 1.8]]],
    arrowUp: [14, [["M7 11.5V2.5M10.5 6L7 2.5L3.5 6", 1.6]]],
    tick: [9.8, [["M2.04167 5.71667L3.47083 7.14583L7.75833 2.65417", 1.54]]],
    more: [16, [
      ["M3.5 9.2C4.16274 9.2 4.7 8.66274 4.7 8C4.7 7.33726 4.16274 6.8 3.5 6.8C2.83726 6.8 2.3 7.33726 2.3 8C2.3 8.66274 2.83726 9.2 3.5 9.2Z", 0, "currentColor"],
      ["M8 9.2C8.66274 9.2 9.2 8.66274 9.2 8C9.2 7.33726 8.66274 6.8 8 6.8C7.33726 6.8 6.8 7.33726 6.8 8C6.8 8.66274 7.33726 9.2 8 9.2Z", 0, "currentColor"],
      ["M12.5 9.2C13.1627 9.2 13.7 8.66274 13.7 8C13.7 7.33726 13.1627 6.8 12.5 6.8C11.8373 6.8 11.3 7.33726 11.3 8C11.3 8.66274 11.8373 9.2 12.5 9.2Z", 0, "currentColor"]
    ]],
    checkCircle: [12, [
      ["M6 11C8.76142 11 11 8.76142 11 6C11 3.23858 8.76142 1 6 1C3.23858 1 1 3.23858 1 6C1 8.76142 3.23858 11 6 11Z", 0, "#3F9A5C"],
      ["M3.7 6.1L5.3 7.7L8.3 4.4", 1.3, "none", "white"]
    ]]
  };
  function icon(name) {
    var spec = ICONS[name];
    return O.svg("svg", { width: spec[0], height: spec[0], viewBox: "0 0 " + spec[0] + " " + spec[0], fill: "none", "aria-hidden": "true" },
      spec[1].map(function (p) {
        return p[1] ? O.svg("path", { d: p[0], "stroke-width": p[1], "stroke-linecap": "round", "stroke-linejoin": "round", stroke: p[3] || "currentColor", fill: p[2] || "none" })
          : O.svg("path", { d: p[0], fill: p[2] });
      }));
  }

  // ---- Platform tiles and the planning dot: the Console's own files (public/design-system/calendar/), loaded from its
  // address. Without OMA_APP_URL, or when a picture can't load, the card shows without it.
  var TILE_OF = { x: "x", twitter: "x", linkedin: "linkedin", instagram: "instagram", tiktok: "tiktok", email: "email", listmonk: "email" };
  function picture(file, size, cls) {
    var src = O.consoleLink("/design-system/calendar/" + file);
    return src ? h("img", { class: cls || null, src: src, alt: "", width: size, height: size, "aria-hidden": "true",
      onError: function (event) { event.target.remove(); } }) : null;
  }
  function tile(item, size) {
    var key = TILE_OF[str(item.platform).toLowerCase()] || (item.kind === "pull-request" ? "docs" : "web");
    return picture(key + ".svg", size, "cal-tile");
  }
  function planningDot(size, cls) { return picture("planning-dot.webp", size, cls); }

  // ---- What a card is (calendar-board.ts, campaign-look.ts, campaign-tone.ts, platform-look.ts).
  var LABELS = { blocker: "Blocker", approval: "Needs approval", published: "Published", planning: "Planning", scheduled: "Scheduled" };
  var ALWAYS = ["blocker", "approval", "published", "planning"];
  function boardStatus(item) {
    if (item.basis === "blocked" || item.deliveryState === "blocked" || item.status === "failed") return "blocker";
    if (item.status === "pending_approval") return "approval";
    if (item.status === "published") return "published";
    if (item.status === "draft") return "planning";
    return "scheduled";
  }
  var WORDS = [
    [/\\bai\\b.*(search|answer|citation)|\\b[ag]eo\\b|citation|llm/i, "AEO"], [/technical|site health|crawl|index/i, "Tech SEO"],
    [/\\babm\\b|named account/i, "ABM"], [/\\bvs\\b|comparison pages?|alternatives to/i, "VS"], [/tutorial|\\bdocs\\b|developer/i, "Docs"],
    [/\\bpr\\b|authority|backlink|outreach|press/i, "PR"], [/social|community|founder posts/i, "Social"], [/launch|release/i, "Launch"],
    [/recruit|hiring|talent/i, "Recruit"], [/email|newsletter|nurture/i, "Email"], [/director|listing/i, "Listings"],
    [/discord/i, "Discord"], [/\\bseo\\b|search|content|commercial page/i, "SEO"], [/\\bads?\\b|paid|ppc/i, "Ads"], [/video|youtube/i, "Video"]
  ];
  var WORD_TONES = { SEO: "mint", AEO: "sky", Social: "lemon", ABM: "peach", Docs: "lilac", Launch: "coral", Email: "pink", VS: "beige", Listings: "sky" };
  var SPARE = ["lilac", "coral", "pink", "beige"];
  function campaignWord(name) {
    for (var i = 0; i < WORDS.length; i += 1) if (WORDS[i][0].test(name)) return WORDS[i][1];
    var longest = name.split(/[^A-Za-z]+/).filter(function (word) { return word.length > 2; })
      .sort(function (a, b) { return b.length - a.length; })[0];
    return longest ? (longest.charAt(0).toUpperCase() + longest.slice(1).toLowerCase()).slice(0, 12) : "Plan";
  }
  function hash(text) {
    var value = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) { value ^= text.charCodeAt(i); value = Math.imul(value, 0x01000193) >>> 0; }
    return value;
  }
  function look(item) {
    var word = campaignWord(str(item.campaignName));
    return { word: word, tone: WORD_TONES[word] || SPARE[hash(str(item.campaignId)) % SPARE.length] };
  }
  var PLATFORM_NAMES = { x: "X", twitter: "X", linkedin: "LinkedIn", discord: "Discord", facebook: "Facebook", instagram: "Instagram",
    github: "GitHub", reddit: "Reddit", slack: "Slack", email: "Email", wordpress: "WordPress", ghost: "Ghost", listmonk: "Listmonk",
    "product-hunt": "Product Hunt", tiktok: "TikTok", youtube: "YouTube", webflow: "Webflow", threads: "Threads", bluesky: "Bluesky" };
  function platformName(platform) { return PLATFORM_NAMES[platform] || (platform ? platform.split("-").join(" ") : "No destination"); }
  var KIND_NAMES = { post: "post", reply: "reply", "directory-listing": "directory listing", "product-launch": "launch",
    "pull-request": "pull request", "profile-update": "profile update" };
  function destinationLabel(item) {
    var where = item.platform ? platformName(str(item.platform)) : "";
    var what = KIND_NAMES[item.kind] || "post";
    return where ? where + " " + what : what.charAt(0).toUpperCase() + what.slice(1);
  }
  function headline(item) {
    return str(item.title) || str(item.excerpt).split("\\n")[0] || destinationLabel({ platform: "", kind: item.kind });
  }

  // ---- Its status in words (calendar-popover.tsx, delivery-state.ts, you-post.ts).
  var STATUS_WORDS = { draft: "Planning", pending_approval: "Needs approval", approved: "Approved", publishing: "Publishing",
    published: "Published", failed: "Blocked" };
  var DELIVERY = { queued: "Queued", held: "Held", going_out: "Going out", blocked: "Blocked" };
  function personPosts(item) { return item.delivery === "person"; }
  function statusLabel(item) {
    if (personPosts(item) && item.status === "approved") return "You post it";
    if (personPosts(item) && item.status === "published") return "You posted it";
    if (item.status === "published" && item.listingState === "sent") return "Sent · in review";
    return item.deliveryState ? DELIVERY[item.deliveryState] || O.words(item.deliveryState) : STATUS_WORDS[item.status] || O.words(item.status);
  }
  function deliveryStatus(item, f) {
    var at = O.toDate(item.scheduledAt), when = at ? f.full.format(at) : "";
    var wait = O.isObject(item.platformWait) ? item.platformWait : null;
    switch (item.deliveryState) {
      case "queued": return { label: "Queued", detail: "The publisher sends it in a few minutes." };
      case "held": return { label: when ? "Held until " + when : "Held", detail: wait ? str(wait.reason) + " (wait " + wait.waits + " of 3)" : "" };
      case "going_out": return { label: "Going out", detail: item.personStep ? "It waits for you: " + item.personStep : "The publisher is sending it now." };
      case "blocked": return { label: "Blocked", detail: [str(item.blockedReason), "Try it again now or at a time you pick, or drop it."].filter(Boolean).join(" ") };
      default: return null;
    }
  }
  var SKIP_REASONS = { off_brand: "Off-brand", weak_facts: "Wrong or weak facts", weak_media: "The picture or video is weak",
    wrong_place: "Not for this network", bad_timing: "Bad timing", too_salesy: "Too salesy", other: "Other" };
  function remadeLine(remade) {
    var note = str(remade.note);
    var reasons = list(remade.why).filter(function (key) { return key !== "other" || !note; }).map(function (key) { return SKIP_REASONS[key] || O.words(key); });
    var words = note.length > 80 ? note.slice(0, 79).trim() + "…" : note;
    var said = reasons.length ? reasons.join(", ") : words ? "“" + words + "”" : "";
    return said ? "Remade after your skip: " + said : "Remade after your skip";
  }

  // ---- Times, in the reader's own time zone, as the Console's board shows them.
  function formats() {
    return {
      day: new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }),
      hm: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
      time: new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }),
      weekday: new Intl.DateTimeFormat("en-US", { weekday: "short" }),
      monthDay: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }),
      full: new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }),
      utcMonthDay: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone
    };
  }
  function zoneLabel(zone, at) {
    var name = "GMT";
    try {
      var part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at)
        .filter(function (p) { return p.type === "timeZoneName"; })[0];
      if (part) name = part.value;
    } catch (e) { name = "GMT"; }
    return name.replace(/^GMT/, "UTC").replace(/^UTC(?=[+-])/, "UTC ");
  }
  function hourLabel(hour) { return (hour % 12 || 12) + " " + (hour < 12 ? "AM" : "PM"); }
  function fieldWhen(at, f) { return f.monthDay.format(at) + ", " + f.weekday.format(at) + " · " + f.time.format(at); }
  function knownWhen(at, f) { return f.weekday.format(at) + ", " + f.monthDay.format(at) + " · " + f.time.format(at); }
  function isoDay(time) { return new Date(time).toISOString().slice(0, 10); }
  /** The seven days shown: a week the tool read has a spare day either side (weekGrid); any other range starts on its start. */
  function weekDays(data) {
    var start = Date.parse(str(data.start)), end = Date.parse(str(data.end));
    var first = isFinite(start) ? Date.parse(isoDay(start) + "T00:00:00Z") : Date.parse(isoDay(Date.now()) + "T00:00:00Z");
    if (isFinite(start) && isFinite(end) && end - start === 9 * DAY) first += DAY;
    var days = [];
    for (var i = 0; i < 7; i += 1) days.push(isoDay(first + i * DAY));
    return days;
  }
  var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function dayName(day) { return DAY_NAMES[new Date(day + "T12:00:00Z").getUTCDay()]; }

  // ---- Reading and writing
  function currentArgs() { return args || Object.assign({}, O.view.input || {}); }
  /** Read another week. The button with this busy key is busy until it shows. */
  function load(next, key) {
    status = { text: "Loading…", tone: "muted" };
    O.render();
    return O.hold("week#" + (key || "read"), O.callTool("read_publication_calendar", next).then(function (answer) {
      args = next; status = null;
      O.show(answer.result);
    }, function (error) { status = { text: error.message, tone: "error" }; O.render(); }));
  }
  function withCampaign(query) { if (currentArgs().campaign) query.campaign = currentArgs().campaign; return query; }
  function shiftWeek(days, by) {
    openKey = null;
    load(withCampaign({ week: isoDay(Date.parse(days[0] + "T00:00:00Z") + by * 7 * DAY) }), by < 0 ? "previous" : "next");
  }
  function keyOf(item) { return str(item.campaignId) + "/" + str(item.id); }
  /** The launch film while it waits: it goes out whenever the owner says they like it, so it has no time to change. */
  function asksFilm(item) { return item.launchFilm === true && item.status === "pending_approval" && !item.platformWait; }
  function editable(item) {
    return Boolean(item.scheduleEditable) && !personPosts(item) && !asksFilm(item) && ["draft", "pending_approval", "approved"].indexOf(str(item.status)) >= 0;
  }
  function reschedule(item, key) {
    var value = edits[key];
    var date = new Date(value);
    if (!value || isNaN(date.getTime()) || date.getTime() <= Date.now()) { notes[key] = { text: "Choose a future date and time.", tone: "error" }; O.render(); return; }
    var at = O.isoWithOffset(value);
    if (!at) { notes[key] = { text: "Pick a date and time.", tone: "error" }; O.render(); return; }
    saving[key] = true;
    notes[key] = { text: "Saving…", tone: "muted" };
    O.render();
    O.hold("save/" + key, O.callTool("schedule_publication", {
      campaign_id: item.campaignId, publication_id: item.id, revision: item.revision,
      schedule_version: O.num(item.scheduleVersion) || 0, status: item.planned ? "planned" : item.status, scheduled_at: at
    }).then(function (answer) {
      saving[key] = false;
      edits[key] = undefined;
      notes[key] = { text: answer.data && answer.data.message ? answer.data.message : "Release time saved.", tone: "ok" };
      return load(currentArgs());
    }, function (error) {
      saving[key] = false;
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    }));
  }
  function openCard(item) {
    var key = keyOf(item);
    openKey = openKey === key ? null : key;
    menuOpen = false; unblock = "";
    O.render();
  }
  function close() { if (!openKey) return; openKey = null; menuOpen = false; O.render(); }
  document.addEventListener("keydown", function (event) { if (event.key === "Escape") close(); });
  document.addEventListener("pointerdown", function (event) {
    var target = event.target;
    if (!openKey || !target || !target.closest || target.closest(".cal-pop, [data-cal-card]")) return;
    close();
  });

  // ---- The board
  function check(on) { return h("span", { class: "cal-check", "data-on": on ? "" : null, "aria-hidden": "true" }, on ? icon("tick") : null); }
  function statusDot(st) {
    return st === "planning" ? planningDot(9, "cal-dot-planning") : h("i", { class: "cal-marker", "data-status": st, "aria-hidden": "true" });
  }
  function card(item, st, f, style, opened) {
    var lk = look(item);
    var time = item.at ? f.time.format(new Date(item.at)) : "";
    var label = headline(item) + " · " + LABELS[st] + (time ? " · " + time : "") + " · " + str(item.campaignName);
    var body = st === "planning" ? [
      h("span", { class: "cal-tag", "data-tint": lk.tone, "data-plain": "" }, [h("i", { "aria-hidden": "true" }), h("b", { text: str(item.campaignName) })]),
      h("span", { class: "cal-card-where" }, [tile(item, 16), h("strong", { text: destinationLabel(item) })])
    ] : [
      h("span", { class: "cal-tag", "data-tint": lk.tone }, [tile(item, 14), h("i", { "aria-hidden": "true" }), h("b", { text: lk.word })]),
      h("strong", { class: "cal-card-title", text: headline(item) }),
      st === "blocker" ? h("span", { class: "cal-card-time", text: "Blocked" }) : null,
      st === "published" ? h("span", { class: "cal-card-time" }, [icon("checkCircle"), "Published"]) : null,
      st === "scheduled" && time ? h("span", { class: "cal-card-time", text: time }) : null
    ];
    return h("button", { type: "button", class: "cal-card", "data-status": st, "data-open": opened ? "" : null, style: style,
      "aria-expanded": opened ? "true" : "false", "aria-haspopup": "dialog", "aria-label": label, "data-cal-card": "",
      onClick: function () { openCard(item); } }, body);
  }

  // ---- The popover a card opens
  function popover(item, f, zone) {
    var key = keyOf(item), st = boardStatus(item), lk = look(item), person = personPosts(item);
    var when = O.toDate(item.at);
    var delivery = item.deliveryState && !person ? deliveryStatus(item, f) : null;
    var canEdit = editable(item) && O.canWrite();
    var posted = item.basis === "published";
    var postBy = O.toDate(item.postBy);
    var whenText = person ? (posted ? "You posted it" + (when ? " · " + fieldWhen(when, f) : "") : "You post it" + (postBy ? " · by " + fieldWhen(postBy, f) : ""))
      : asksFilm(item) ? ${JSON.stringify(filmWhen)}
      : when ? fieldWhen(when, f) + (posted ? " · Posted" : "")
        : item.basis === "blocked" ? "When you try it again" : "As soon as it is approved";
    var account = str(item.account);
    if (account && account.charAt(0) !== "@" && /^[\\w.]+$/.test(account)) account = "@" + account;
    var sub = st === "planning" ? str(item.campaignName) : [account, str(item.campaignName)].filter(Boolean).join(" · ");
    var reason = str(item.blockedReason) || str(item.error) || (O.isObject(item.blocked) ? str(item.blocked.error) : "");
    var detail = delivery && delivery.detail && reason && delivery.detail.indexOf(reason) === 0 ? delivery.detail.slice(reason.length).trim() : delivery && delivery.detail;
    if (st === "blocker" && O.isObject(item.blocked) && item.blocked.nextStep === "sender_mismatch") {
      reason = "Is this mail really from " + platformName(str(item.platform)) + "?";
      detail = "OMA did not open it. Open it in Approvals to answer.";
    }
    // Agents write Markdown; a card's one line shows the words only.
    reason = reason.replace(/\\*\\*|\\u0060/g, "");
    var approval = item.status !== "draft" ? O.consoleLink("/approvals/" + encodeURIComponent(str(item.campaignId)) + "/" + encodeURIComponent(str(item.id))) : "";
    var about = "About the " + (st === "blocker" ? "blocked " : "") + destinationLabel(item) + " “" + headline(item) + "” in " + str(item.campaignName) + " (" + (item.planned ? "planned post " : "publication ") + str(item.id) + "): ";
    var note = notes[key];

    var more = [
      approval ? h("button", { type: "button", role: "menuitem", text: "Open in Approvals", opens: approval }) : null,
      item.url && st !== "published" ? h("button", { type: "button", role: "menuitem", text: "View live ↗", opens: item.url }) : null
    ].filter(Boolean);

    var field;
    if (canEdit) {
      var saved = item.scheduledAt ? O.localInput(item.scheduledAt) : "";
      var value = edits[key] !== undefined ? edits[key] : saved;
      var shown = h("span", { "aria-hidden": "true", text: value && !isNaN(new Date(value).getTime()) ? fieldWhen(new Date(value), f) : "Pick a date and time" });
      var input = h("input", { type: "datetime-local", value: value, required: "", disabled: saving[key] ? true : null,
        "aria-label": (item.scheduledAt ? "Move release time" : "Set release time") + " (" + zone + ")",
        onInput: function (event) {
          edits[key] = event.target.value;
          var at = new Date(event.target.value);
          shown.textContent = event.target.value && !isNaN(at.getTime()) ? fieldWhen(at, f) : "Pick a date and time";
        } });
      field = h("div", { class: "cal-schedule oma-write" }, [
        h("label", { class: "cal-field", "data-editable": "", onClick: function (event) {
          if (event.target !== input && !input.disabled) { try { if (input.showPicker) input.showPicker(); } catch (e) { input.focus(); } }
        } }, [icon("calendar16"), shown, input]),
        note ? h("p", { role: note.tone === "error" ? "alert" : "status", class: note.tone === "error" ? "ds-problem" : "cal-pop-note", text: note.text }) : null
      ]);
    } else {
      field = h("p", { class: "cal-field" }, [icon("calendar16"), h("span", { text: whenText })]);
    }

    var actions = [
      canEdit ? h("button", { type: "button", class: "cal-btn oma-write", busy: "save/" + key, text: "Save changes", disabled: saving[key] ? true : null, onClick: function () {
        var saved = item.scheduledAt ? O.localInput(item.scheduledAt) : "";
        if (edits[key] === undefined || edits[key] === saved) { close(); return; }
        reschedule(item, key);
      } }) : null,
      item.status === "pending_approval" && approval ? h("button", { type: "button", class: "cal-btn", "data-tone": "ink", opens: approval },
        [icon("check14"), asksFilm(item) ? "Watch it and answer" : "Review and approve"]) : null,
      person && item.status === "approved" && approval ? h("button", { type: "button", class: "cal-btn", "data-tone": "ink", text: "Post it yourself", opens: approval }) : null,
      st === "published" && item.url ? h("button", { type: "button", class: "cal-btn", "data-tone": "ink",
        text: (item.listingState === "sent" ? "See what OMA sent" : "View post") + " ↗", opens: item.url }) : null
    ].filter(Boolean);

    var excerpt = str(item.excerpt);
    var mediaCount = O.num(item.mediaCount) || 0;
    var askInput;
    return h("div", { class: "cal-pop", role: "dialog", "aria-modal": "false", "aria-label": headline(item), tabindex: "-1", "data-status": st }, [
      h("span", { class: "cal-pop-pointer", "aria-hidden": "true" }),
      h("div", { class: "cal-pop-top" }, [
        h("span", { class: "cal-tag", "data-tint": lk.tone, "data-plain": st === "planning" ? "" : null }, [
          st !== "planning" ? tile(item, 14) : null, h("i", { "aria-hidden": "true" }), h("b", { text: st === "planning" ? str(item.campaignName) : lk.word })
        ]),
        h("span", { class: "cal-pop-status", "data-status": st }, [
          st === "planning" ? planningDot(8) : h("i", { "aria-hidden": "true" }),
          st === "blocker" ? "Blocked" : delivery ? delivery.label : statusLabel(item)
        ]),
        h("span", { class: "cal-pop-spacer" }),
        more.length ? h("span", { class: "cal-menu" }, [
          h("button", { type: "button", class: "cal-icon-btn", "aria-label": "More", "aria-haspopup": "menu", "aria-expanded": menuOpen ? "true" : "false",
            onClick: function () { menuOpen = !menuOpen; O.render(); } }, icon("more")),
          menuOpen ? h("span", { class: "cal-menu-list", role: "menu" }, more) : null
        ]) : null,
        h("button", { type: "button", class: "cal-icon-btn", "aria-label": "Close", onClick: close }, icon("close16"))
      ]),
      h("h2", { text: st === "planning" ? destinationLabel(item) : headline(item) }),
      h("div", { class: "cal-pop-details" }, [
        field,
        h("div", { class: "cal-pop-where" }, [tile(item, 16), h("span", {}, [h("strong", { text: destinationLabel(item) }), sub ? h("small", { text: sub }) : null])])
      ]),
      st === "blocker" && reason ? h("div", { class: "cal-pop-waiting" }, [
        h("b", { text: "WAITING ON" }), h("strong", { text: reason }), detail ? h("p", { text: detail }) : null
      ]) : null,
      st === "blocker" ? h("form", { class: "cal-pop-ask", onSubmit: function (event) {
        event.preventDefault();
        var text = askInput.value.trim();
        if (!text) return;
        O.sendMessage(about + text, "ask/" + key).then(function () { if (openKey === key) { unblock = ""; close(); } });
      } }, [
        askInput = h("input", { "aria-label": "How should OMA unblock this?", placeholder: "How should OMA unblock this?", value: unblock,
          onInput: function (event) { unblock = event.target.value; } }),
        h("button", { type: "submit", busy: "ask/" + key, "aria-label": "Ask OMA" }, icon("arrowUp"))
      ]) : null,
      st === "planning" ? h("div", { class: "cal-pop-knows" }, [
        h("b", { text: "WHAT OMA KNOWS" }),
        h("p", {}, [h("span", { text: "Campaign" }), h("strong", { text: str(item.campaignName) })]),
        h("p", {}, [h("span", { text: "Platform" }), h("strong", { text: destinationLabel(item) })]),
        h("p", {}, [h("span", { text: "Goes live" }), h("strong", { text: when ? knownWhen(when, f) : "Once it is approved" })]),
        h("p", { "data-unknown": item.title ? null : "" }, [h("span", { text: "Topic" }), h("strong", { text: str(item.title) || "Planning" })])
      ]) : null,
      excerpt && st !== "blocker" && st !== "planning" ? h("div", { class: "cal-pop-preview" }, [
        h("div", { class: "cal-pop-author" }, [
          h("span", { "aria-hidden": "true", text: (str(item.account) || str(item.campaignName) || "O").replace(/^@/, "").charAt(0).toUpperCase() }),
          h("span", {}, [h("strong", { text: str(item.account) || str(item.campaignName) }),
            h("small", { text: (item.platform ? platformName(str(item.platform)) : destinationLabel(item)) + (when ? " · " + f.weekday.format(when) + " " + f.time.format(when) : "") })]),
          tile(item, 14)
        ]),
        h("p", { text: excerpt + (excerpt.length >= 280 ? "…" : "") }),
        mediaCount > 0 ? h("small", { text: mediaCount + " media file" + (mediaCount === 1 ? "" : "s") }) : null
      ]) : null,
      item.note ? h("p", { class: "cal-pop-note" }, [h("b", { text: "Note from OMA: " }), str(item.note)]) : null,
      asksFilm(item) ? h("p", { class: "cal-pop-note", text: ${JSON.stringify(filmQuestion)} }) : null,
      item.status === "pending_approval" && O.isObject(item.remadeAfter) ? h("p", { class: "cal-pop-note", text: remadeLine(item.remadeAfter) }) : null,
      delivery && delivery.detail && st !== "blocker" ? h("p", { class: "cal-pop-note", text: delivery.detail }) : null,
      item.error && st !== "blocker" ? h("p", { class: "ds-problem", text: str(item.error) }) : null,
      person && item.status === "pending_approval" ? h("p", { class: "cal-pop-note", text: "You post this one from your own account once you approve it. OMA doesn’t post it." }) : null,
      person && item.status === "approved" ? h("p", { class: "cal-pop-note", text: "Approved. Post it from your account, then tap “I posted it”." }) : null,
      item.approvalSource ? h("p", { class: "cal-pop-note", text: item.approvalSource === "human" ? "Approved by a person" : "Approved automatically" }) : null,
      actions.length ? h("div", { class: "cal-pop-actions" }, actions) : null,
      !canEdit && note ? h("p", { role: "status", class: note.tone === "error" ? "ds-problem" : "cal-pop-note", text: note.text }) : null
    ]);
  }

  // After each render: keep the board's scroll, and set the popover beside its card the way the Console places it.
  function settle(week, firstTop) {
    var body = document.querySelector(".cal-board-body");
    if (body) {
      if (board.week !== week || board.top === null) { board.week = week; board.top = firstTop; board.left = 0; }
      body.scrollTop = board.top;
      body.parentNode.scrollLeft = board.left;
    }
    place();
  }
  function place() {
    var main = document.querySelector(".cal-main"), pop = main && main.querySelector(".cal-pop");
    if (!pop) { if (main) main.style.minHeight = ""; return; }
    var anchor = main.querySelector(".cal-card[data-open]");
    var mb = main.getBoundingClientRect(), pb = pop.getBoundingClientRect(), gap = 12;
    var left, top, side = null, pointer = null;
    if (!anchor) { left = Math.max(0, (mb.width - pb.width) / 2); top = 12; }
    else {
      var a = anchor.getBoundingClientRect(), ax = a.left - mb.left, ay = a.top - mb.top;
      var right = ax + a.width + gap + pb.width <= mb.width;
      left = right ? ax + a.width + gap : Math.max(0, ax - gap - pb.width);
      top = Math.min(Math.max(0, ay - 66), Math.max(0, mb.height - pb.height));
      pointer = Math.min(Math.max(20, ay + Math.min(a.height, 106) / 2 - top), pb.height - 20);
      side = right ? "right" : "left";
    }
    main.style.minHeight = top + pb.height > mb.height ? Math.ceil(top + pb.height + 4) + "px" : "";
    pop.style.left = left + "px";
    pop.style.top = top + "px";
    if (pointer !== null) pop.style.setProperty("--pointer", pointer + "px");
    if (side) pop.setAttribute("data-side", side);
    pop.setAttribute("data-placed", "");
  }

  O.start("calendar", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var items = list(data.publications).concat(list(data.planned)).filter(O.isObject);
    var f = formats(), zone = f.zone;
    var days = weekDays(data);
    var names = days.map(dayName);
    var today = f.day.format(new Date());

    var placed = [], loose = [];
    items.forEach(function (item) {
      if (!item.at) { loose.push(item); return; }
      var at = new Date(item.at);
      if (isNaN(at.getTime())) return;
      var column = days.indexOf(f.day.format(at));
      if (column < 0) return;
      var hm = f.hm.format(at).split(":").map(Number);
      placed.push({ item: item, column: column, minutes: (hm[0] % 24) * 60 + hm[1], status: boardStatus(item) });
    });
    var counts = {};
    placed.forEach(function (c) { counts[c.status] = (counts[c.status] || 0) + 1; });
    var listed = Object.keys(LABELS).filter(function (st) { return ALWAYS.indexOf(st) >= 0 || counts[st]; });
    var visible = placed.filter(function (c) { return !off[c.status]; });
    var looseShown = loose.filter(function (item) { return !off[boardStatus(item)]; });

    var bottoms = {};
    var cards = visible.slice().sort(function (a, b) { return a.column - b.column || a.minutes - b.minutes; }).map(function (c) {
      var top = Math.max(TOP + (c.minutes / 60) * HOUR + 3, (bottoms[c.column] || 0) + 4);
      bottoms[c.column] = top + (c.status === "planning" || c.status === "approval" ? 78 : 106);
      return { item: c.item, column: c.column, minutes: c.minutes, status: c.status, top: top };
    });
    var dayTags = days.map(function (day, column) {
      var on = placed.filter(function (c) { return c.column === column; });
      if (!on.length) return null;
      if (on.some(function (c) { return c.status === "planning"; })) return "planning";
      return on.every(function (c) { return c.status === "published" || c.status === "scheduled"; }) ? "ready" : null;
    });
    var todayColumn = days.indexOf(today);
    var nowAt = null;
    if (todayColumn >= 0) {
      var nowHm = f.hm.format(new Date()).split(":").map(Number);
      nowAt = { top: TOP + (((nowHm[0] % 24) * 60 + nowHm[1]) / 60) * HOUR, label: ((nowHm[0] % 12) || 12) + ":" + ("0" + nowHm[1]).slice(-2) };
    }
    var opened = openKey ? items.filter(function (item) { return keyOf(item) === openKey; })[0] : null;
    if (openKey && !opened) openKey = null;
    // The board opens on its earliest card; an empty week on now, or 9 AM.
    var firstTop = cards.length ? Math.floor(Math.min.apply(null, cards.map(function (c) { return c.minutes; })) / 60) * HOUR
      : nowAt ? Math.max(0, nowAt.top - 150) : 9 * HOUR;
    setTimeout(function () { settle(days[0], firstTop); }, 0);

    var first = new Date(days[0] + "T12:00:00Z"), last = new Date(days[6] + "T12:00:00Z");
    var range = f.utcMonthDay.format(first) + " – " + (days[0].slice(5, 7) === days[6].slice(5, 7) ? String(Number(days[6].slice(8))) : f.utcMonthDay.format(last)) + ", " + days[6].slice(0, 4);
    var grid = [];
    dayTags.forEach(function (tag, column) {
      if (tag === "planning" && column !== todayColumn) grid.push(h("span", { class: "cal-planning-tint", style: "--column:" + column, "aria-hidden": "true" }));
    });
    if (todayColumn >= 0) grid.push(h("span", { class: "cal-today-tint", style: "--column:" + todayColumn, "aria-hidden": "true" }));
    days.forEach(function (day, column) { grid.push(h("span", { class: "cal-column-line", style: "--column:" + column, "aria-hidden": "true" })); });
    for (var hour = 0; hour < 24; hour += 1) {
      grid.push(h("div", { "aria-hidden": "true" }, [
        h("span", { class: "cal-hour-line", style: "top:" + (TOP + hour * HOUR) + "px" }),
        h("span", { class: "cal-half-line", style: "top:" + (TOP + hour * HOUR + HOUR / 2) + "px" }),
        h("span", { class: "cal-hour", style: "top:" + (TOP + hour * HOUR - 7) + "px", text: hourLabel(hour) })
      ]));
    }
    if (nowAt) grid.push(h("div", { class: "cal-now", style: "top:" + nowAt.top + "px", "aria-label": "Now, " + nowAt.label }, [
      h("span", { class: "cal-now-label", text: nowAt.label }), h("i", { "aria-hidden": "true" })
    ]));
    if (opened) grid.push(h("span", { class: "cal-veil", "aria-hidden": "true" }));
    cards.forEach(function (c) { grid.push(card(c.item, c.status, f, "top:" + c.top + "px;--column:" + c.column, opened === c.item)); });

    var skipped = O.num(data.skipped) || 0;
    var unavailable = list(data.unavailableCampaigns);
    return h("div", { class: "cal-page" }, [
      h("header", { class: "cal-head" }, [
        h("div", {}, [
          h("h1", {}, [icon("railCalendar"), "Calendar"]),
          h("p", { text: "Every Plan OMA will post, publish or send, on the day it goes live." })
        ]),
        h("nav", { class: "cal-week", "aria-label": "Pick a week" }, [
          h("div", { class: "cal-mini-head" }, [
            h("button", { type: "button", busy: "week#previous", "aria-label": "Previous week", onClick: function () { shiftWeek(days, -1); } }, icon("chevL")),
            h("strong", { "aria-live": "polite", text: range }),
            h("button", { type: "button", busy: "week#next", "aria-label": "Next week", onClick: function () { shiftWeek(days, 1); } }, icon("chevR"))
          ]),
          h("button", { type: "button", class: "cal-btn", busy: "week#this", text: "This week", onClick: function () { openKey = null; load(withCampaign({}), "this"); } })
        ])
      ]),
      h("ul", { class: "cal-status-list", "aria-label": "Status" }, listed.map(function (st) {
        return h("li", {}, h("label", {}, [
          h("input", { type: "checkbox", class: "sr-only", checked: !off[st], onChange: function () { off[st] = !off[st]; O.render(); } }),
          check(!off[st]), statusDot(st), h("span", { text: LABELS[st] }),
          h("b", { class: "cal-count", "data-status": st, text: String(counts[st] || 0) })
        ]));
      })),
      status ? h("p", { class: "cal-note status " + status.tone, role: "status", text: status.text }) : null,
      data.truncated ? h("p", { class: "cal-note", text: "Only the first 500 publications are shown. Pick a shorter range to see the rest." }) : null,
      unavailable.length ? h("p", { class: "cal-note", text: "Couldn’t read publications for " + unavailable.join(", ") + "." }) : null,
      skipped > 0 ? h("p", { class: "cal-note", text: skipped + " publication" + (skipped === 1 ? "" : "s") + " couldn’t be read and " + (skipped === 1 ? "isn’t" : "aren’t") + " shown." }) : null,
      !items.length ? h("p", { class: "cal-note", text: "Nothing scheduled in this range." }) : null,
      h("div", { class: "cal-main" }, [
        h("section", { class: "cal-board", "aria-label": "Week of " + f.utcMonthDay.format(first), "data-open": opened ? "" : null }, [
          h("div", { class: "cal-board-scroll", onScroll: function (event) { board.left = event.target.scrollLeft; if (openKey) place(); } }, [
            h("div", { class: "cal-board-head" }, [
              h("span", { class: "cal-zone", title: zone, text: zoneLabel(zone, first) }),
              days.map(function (day, column) {
                return h("div", { class: "cal-day", "data-today": day === today ? "" : null }, [
                  h("span", { text: names[column].toUpperCase() }),
                  h("strong", { text: String(Number(day.slice(8))) }),
                  dayTags[column] === "ready" ? h("span", { class: "cal-day-tag", "data-tag": "ready" }, [h("i", { "aria-hidden": "true" }), "Ready"]) : null,
                  dayTags[column] === "planning" ? h("span", { class: "cal-day-tag", "data-tag": "planning" }, [planningDot(8), "Planning"]) : null
                ]);
              })
            ]),
            h("div", { class: "cal-board-body", onScroll: function (event) { board.top = event.target.scrollTop; if (openKey) place(); } },
              h("div", { class: "cal-grid", style: "height:" + (TOP + 24 * HOUR + 16) + "px" }, grid))
          ])
        ]),
        looseShown.length ? h("section", { class: "cal-loose", "aria-label": "No time on the board" }, [
          h("h2", {}, ["No time on the board ", h("b", { text: String(looseShown.length) })]),
          h("p", { text: "Blocked deliveries wait for you: try one again now or at a time you pick, or drop it. Ones saved before every publication needed a release time go out as soon as they are approved, unless you give them a time." }),
          h("ul", {}, looseShown.map(function (item) { return h("li", {}, card(item, boardStatus(item), f, null, opened === item)); }))
        ]) : null,
        opened ? popover(opened, f, zone) : null
      ])
    ]);
  });
})();
`,
};
