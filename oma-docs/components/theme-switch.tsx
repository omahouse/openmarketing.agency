'use client';

import { useTheme } from 'next-themes';
import { type MouseEvent, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

const subscribe = () => () => {};

/**
 * Moving between the home page and the docs remounts the switch (each has its own layout), and a CSS animation
 * restarts from 0 on mount, so the wave jumped back mid-sway. Starting it at the page's time origin keeps every
 * remount on the same beat, so the sway carries on.
 */
function keepWaveOnBeat(wave: SVGSVGElement | null) {
  wave?.getAnimations().forEach((animation) => {
    animation.startTime = 0;
  });
}

/**
 * A light/dark switch in the Console's harbor style (Fumadocs `slots.themeSwitch`).
 * Day: a harbor-sky well with a lemon sun cushion over a swaying wave crest.
 * Night: a harbor-navy well with a cream moon and lemon stars.
 * Colors, shadows and easings come from oma-console/components/design-system/tokens.css; the wave
 * sways on the sea's timing (sea.css). The look follows the `.dark` class on <html>, so it is right
 * before hydration. Switching reveals the new theme in a circle from the switch where View
 * Transitions exist, and only fades when the reader prefers reduced motion.
 */
export function ThemeSwitch({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const isDark = mounted && resolvedTheme === 'dark';

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    const next = isDark ? 'light' : 'dark';
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduceMotion) {
      setTheme(next);
      return;
    }

    const box = event.currentTarget.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    const transition = document.startViewTransition(() => flushSync(() => setTheme(next)));
    transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        {
          duration: 650,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', // --out
          pseudoElement: '::view-transition-new(root)',
        },
      );
    });
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={mounted ? isDark : undefined}
      aria-label="Dark mode"
      data-theme-toggle=""
      onClick={toggle}
      className={`oma-theme-switch ${className ?? ''}`}
    >
      <span className="oma-theme-switch-star" aria-hidden="true" />
      <span className="oma-theme-switch-star" aria-hidden="true" />
      <span className="oma-theme-switch-star" aria-hidden="true" />
      <svg
        ref={keepWaveOnBeat}
        className="oma-theme-switch-wave"
        viewBox="0 0 80 10"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 6 Q5 1 10 6 T20 6 T30 6 T40 6 T50 6 T60 6 T70 6 T80 6 V10 H0 Z" />
      </svg>
      <span className="oma-theme-switch-knob" aria-hidden="true">
        <span className="oma-theme-switch-crater" />
        <span className="oma-theme-switch-crater" />
      </span>
    </button>
  );
}
