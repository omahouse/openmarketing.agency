import type { CSSProperties } from 'react';
import { Sailboat } from '@/components/sailboat';

/**
 * The Console's onboarding sea (oma-console/components/design-system/sea.tsx and sea.css), filling the rest of the
 * home hero below the copy: the sea picture with its lighthouse and two lines of crests on the sea's
 * 4s sway and 2s lift. Lengths are the Figma frame's pixels times --u, as in the Console, so the water lines up with
 * the design. The stage grows with the screen and the horizon rises with it, up to the Console's highest (330), so the
 * water fills the first screen down to its bottom edge. The rust-hull sailboat rides the water toward the
 * lighthouse. At night the water darkens, the lighthouse's lamp (at the top of its dome) and its two windows are lit,
 * the boat shows a masthead light and a few lemon stars come out and twinkle, as on the theme
 * switch. The swell strips of the Console's sea are left out (calm water): their edges would show here.
 */
export function HarborSea() {
  return (
    <div className="home-sea-stage" aria-hidden="true">
      <div className="home-sea" style={{ '--sea-picture': 'url(/images/sea.webp)' } as CSSProperties}>
        <div className="home-sea-water">
          <div className="home-sea-picture" />
          <div className="home-sea-crests">
            <svg className="home-sea-crest" data-crest="far" viewBox="0 0 1430 45.0156" preserveAspectRatio="none">
              <defs>
                <linearGradient id="home-sea-far" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#8ccfe6" />
                  <stop offset="0.5" stopColor="#5fb9db" />
                  <stop offset="1" stopColor="#5fb9db" stopOpacity="0" />
                </linearGradient>
                <filter id="home-sea-foam" x="0" y="0" width="1" height="1.06">
                  <feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="alpha" />
                  <feOffset dy="2.5" />
                  <feGaussianBlur stdDeviation="2" />
                  <feComposite in2="alpha" operator="arithmetic" k2="-1" k3="1" />
                  <feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.5 0" />
                  <feBlend in2="SourceGraphic" />
                </filter>
              </defs>
              <path
                filter="url(#home-sea-foam)"
                fill="url(#home-sea-far)"
                d="M0 45.0156V19.0156C72 -0.984376 144 0.0156243 240 19.0156C324 -6.98438 408 -5.68438 520 19.0156C586 1.01562 652 1.91562 740 19.0156C830 -4.98438 920 -3.78437 1040 19.0156C1118 -2.98438 1196 -1.88438 1300 19.0156C1339 1.68229 1378 2.54896 1430 19.0156V45.0156H0Z"
              />
            </svg>
            <svg className="home-sea-crest" data-crest="back" viewBox="0 0 1370 43.1647" preserveAspectRatio="none">
              <defs>
                <linearGradient id="home-sea-back" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#55b4d9" />
                  <stop offset="0.5" stopColor="#3aa0cb" />
                  <stop offset="1" stopColor="#3aa0cb" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                filter="url(#home-sea-foam)"
                fill="url(#home-sea-back)"
                d="M0 43.1647V13.1647C54 0.164663 108 0.814663 180 13.1647C244.5 -3.83534 309 -2.98534 395 13.1647C444.5 1.16466 494 1.76466 560 13.1647C630.5 -4.83534 701 -3.93534 795 13.1647C853.5 -0.835337 912 -0.135337 990 13.1647C1051.5 -2.83534 1113 -2.03534 1195 13.1647C1246 2.16466 1297 2.71466 1365 13.1647C1366.5 12.598 1368 12.6263 1370 13.1647V43.1647H0Z"
              />
            </svg>
          </div>
          <div className="home-sea-haze" />
        </div>
        <span className="home-sea-lamp" />
        {/* The lighthouse's two windows, lit at night. Divs, so the stars' span:nth-of-type places stay put. */}
        <div className="home-sea-window" data-window="upper" />
        <div className="home-sea-window" data-window="lower" />
        <span className="home-sea-star" />
        <span className="home-sea-star" />
        <span className="home-sea-star" />
        <span className="home-sea-star" />
        <Sailboat className="home-sea-boat" />
      </div>
    </div>
  );
}
