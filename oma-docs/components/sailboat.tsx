import type { CSSProperties } from 'react';

const picture = '/images/sailboat.webp';

/**
 * The Console's sailboat with its rust hull (oma-console/components/design-system/sea.tsx).
 * The picture's hull is blue; a rust layer in `color` blend, masked to the hull, makes it brown
 * and keeps the sails' colors. At night (dark mode) a navy wash, cut to the boat's shape, takes it
 * to dusk like the sea, and a masthead light under the flag glows over the sails. Everything sits in
 * the body, so it rocks with the boat. Size it with a width class.
 */
export function Sailboat({ className }: { className?: string }) {
  return (
    <span
      className={`oma-sailboat ${className ?? ''}`}
      aria-hidden="true"
      style={{ '--sailboat-picture': `url(${picture})` } as CSSProperties}
    >
      <span className="oma-sailboat-body">
        <img src={picture} alt="" />
        <span className="oma-sailboat-hull" />
        <span className="oma-sailboat-night" />
        <span className="oma-sailboat-glow" />
        <span className="oma-sailboat-lantern" />
      </span>
    </span>
  );
}
