// The page size of a take, CSS px. A plan may set `view` ({"w": 600, "h": 850} or "600x850") to record at a narrow page:
// a 9:16 video of an app that reflows reads well from a narrow take, while a wide desktop page shown whole in 9:16 does not.
// The take log keeps the size it was recorded at; studio.mjs, carousel.mjs, pick.mjs and frames.py read it from there.
export const DEFAULT_VIEW = { w: 1600, h: 900 };
const LIMITS = { w: [360, 1920], h: [560, 1400] };

/** The plan's view, checked, or the default. Throws on a size the kit cannot record well. */
export function planView(plan) {
  let v = plan?.view;
  if (v == null) return { ...DEFAULT_VIEW };
  if (typeof v === 'string') { const m = v.match(/^(\d+)x(\d+)$/); v = m ? { w: +m[1], h: +m[2] } : null; }
  if (!v || !Number.isFinite(v.w) || !Number.isFinite(v.h)) throw new Error(`plan view must be {"w": 600, "h": 850} or "600x850", not ${JSON.stringify(plan.view)}`);
  for (const k of ['w', 'h']) if (v[k] < LIMITS[k][0] || v[k] > LIMITS[k][1]) throw new Error(`plan view ${k} ${v[k]} is outside ${LIMITS[k].join('-')} px`);
  return { w: Math.round(v.w), h: Math.round(v.h) };
}

/** The size a take was recorded at: its log's `view`, else the plan's view (takes from older kits were 1600x900). */
export function takeView(log, plan) {
  const v = log?.view;
  return v?.w && v?.h ? { w: v.w, h: v.h } : planView(plan);
}

/** --view 600x850 on the command line, else the plan's view. */
export function viewArg(args, plan) {
  const i = args.indexOf('--view');
  return i >= 0 ? planView({ view: args[i + 1] }) : planView(plan);
}
