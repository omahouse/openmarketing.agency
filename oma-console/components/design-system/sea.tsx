/**
 * The onboarding sea: open water with a lighthouse along the bottom of the screen, its crests and swells moving, and the
 * sky fading into the white page. Children sit in the sea's own coordinates, so a boat or a thought drawn there moves
 * with the water. Positions are the Figma frame's, in `--u`: one design pixel, growing with screens wider than 1440.
 */

import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

import { mascots, scenes } from "./art";

/**
 * `horizon` is how far the far crests sit above the bottom of the screen, in design pixels. `rise` brings the sea up
 * from below as the screen opens. `calm` is the low water of the research and campaign screens: the crests drift 60
 * to the right and the two swells are gone. `from` sinks a calm sea in from another horizon (the start screen's 217)
 * on the design's hand-over: still for 0.5s, then down over 3s while the crests drift and the swells fade.
 */
export function Sea({ horizon = 217, rise = false, calm = false, from, className, children }: {
  horizon?: number; rise?: boolean; calm?: boolean; from?: number; className?: string; children?: ReactNode;
}) {
  const picture = scenes.sea.src;
  return (
    <div className={cn("ds-sea", className)} data-rise={rise || undefined} data-calm={calm || undefined}
      data-from={from === undefined ? undefined : from} aria-hidden="true"
      style={{
        "--sea-horizon": horizon, "--sea-from": from === undefined ? 0 : from - horizon,
        "--sea-picture": picture ? `url(${picture})` : "none",
      } as CSSProperties}>
      <div className="ds-sea-water">
        <div className="ds-sea-picture" />
        <div className="ds-sea-crests">
          <svg className="ds-sea-crest" data-crest="far" viewBox="0 0 1430 45.0156" preserveAspectRatio="none">
            <defs>
              <linearGradient id="ds-sea-far" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#8ccfe6" /><stop offset="0.5" stopColor="#5fb9db" /><stop offset="1" stopColor="#5fb9db" stopOpacity="0" />
              </linearGradient>
              <filter id="ds-sea-foam" x="0" y="0" width="1" height="1.06">
                <feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="alpha" />
                <feOffset dy="2.5" /><feGaussianBlur stdDeviation="2" />
                <feComposite in2="alpha" operator="arithmetic" k2="-1" k3="1" />
                <feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.5 0" />
                <feBlend in2="SourceGraphic" />
              </filter>
            </defs>
            <path filter="url(#ds-sea-foam)" fill="url(#ds-sea-far)" d="M0 45.0156V19.0156C72 -0.984376 144 0.0156243 240 19.0156C324 -6.98438 408 -5.68438 520 19.0156C586 1.01562 652 1.91562 740 19.0156C830 -4.98438 920 -3.78437 1040 19.0156C1118 -2.98438 1196 -1.88438 1300 19.0156C1339 1.68229 1378 2.54896 1430 19.0156V45.0156H0Z" />
          </svg>
          <svg className="ds-sea-crest" data-crest="back" viewBox="0 0 1370 43.1647" preserveAspectRatio="none">
            <defs>
              <linearGradient id="ds-sea-back" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#55b4d9" /><stop offset="0.5" stopColor="#3aa0cb" /><stop offset="1" stopColor="#3aa0cb" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path filter="url(#ds-sea-foam)" fill="url(#ds-sea-back)" d="M0 43.1647V13.1647C54 0.164663 108 0.814663 180 13.1647C244.5 -3.83534 309 -2.98534 395 13.1647C444.5 1.16466 494 1.76466 560 13.1647C630.5 -4.83534 701 -3.93534 795 13.1647C853.5 -0.835337 912 -0.135337 990 13.1647C1051.5 -2.83534 1113 -2.03534 1195 13.1647C1246 2.16466 1297 2.71466 1365 13.1647C1366.5 12.598 1368 12.6263 1370 13.1647V43.1647H0Z" />
          </svg>
        </div>
        <div className="ds-sea-swell" data-swell="middle" />
        <div className="ds-sea-swell" data-swell="front" />
        <div className="ds-sea-haze" />
        {children}
      </div>
    </div>
  );
}

/** The sailboat, its hull tinted rust, rocking on the water. Screens place it with a class. */
export function Sailboat({ className, style }: { className?: string; style?: CSSProperties }) {
  const picture = mascots.sailboat.src;
  return (
    <span className={cn("ds-sailboat", className)} aria-hidden="true"
      style={{ "--sailboat-picture": picture ? `url(${picture})` : "none", ...style } as CSSProperties}>
      <span className="ds-sailboat-body">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={picture ?? undefined} alt="" />
        <span className="ds-sailboat-hull" />
      </span>
    </span>
  );
}
