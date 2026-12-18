// A worked example of a launch film on the stage (Tidewell, the meeting-notes product in the play's example.md).
// Read it for how the pieces fit; never reuse its words, data or timings. Your film follows ONE project of the real
// product from input to result, rebuilt from the captures.
//
// The shape: open in action (the product already moving under the first line), two or three features on the same
// project (each: the line, the camera moving to where the change happens, the change), the result big grown out of the
// row it came from, one feature in the side-by-side composition (product right, line left), a run of real
// alternatives, the closing question above the last state, and the end card flooding out of the last object pressed.
//
// Framing: every focus box holds whole elements (its edge runs between rows, never through a word) and fits the stage
// at the zoom that puts the component's smallest text at 30 px. When one does not, the render stops and names the fix.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { Ground, Typing, at, ease } from '../../kit';
import { Arrive, Brand, LEFT_LINE, Line, Lockup, Mark, onScreen, Product, Result, Run, STAGE_RIGHT, useBrandFont, useStep } from './stage';

// The brand: its ground, ink and one accent from its design system; its own typeface from public/.
const BRAND: Brand = { ground: '#F4F6F5', ink: '#10201B', accent: '#127A5B', font: 'Tidewell Sans' };
const MUTED = '#4F605B';
const RULE = '#DCE3E0';

// One timeline: every scene reads its frames from here (30 fps).
const T = {
  open: 0,
  notes: 8, // the meeting notes stream in
  decision: 72, // the product marks the decision
  result: 150, // the decision, big
  issue: 222, // filed as an issue (side by side)
  chips: 290,
  run: 380, // other decisions it caught
  board: 478, // the closing state: this week's board
  press: 560,
  shared: 572,
  ask: 600,
  lockup: 660,
  end: 810,
} as const;

export const JOINS: ({ at: number; len: number } | number)[] = [
  { at: T.result - 6, len: 20 },
  { at: T.issue - 8, len: 18 },
  { at: T.run - 6, len: 14 },
  { at: T.board - 8, len: 18 },
  { at: T.lockup, len: 33 },
];
export const LOCKUP = T.lockup;

const ui: React.CSSProperties = { fontFamily: BRAND.font, color: BRAND.ink };

// The notes view, rebuilt at its own size from the capture (1200 x 760 px; its smallest text is 20 px). Rows are
// spaced so a focus box can stop between them.
const Notes: React.FC = () => (
  <div style={{ ...ui, width: 1200, height: 760, padding: 44, boxSizing: 'border-box' }}>
    <div style={{ fontSize: 20, color: MUTED }}>Weekly product sync · 12 people · 34 min</div>
    <div style={{ fontSize: 44, fontWeight: 650, letterSpacing: '-0.02em', marginTop: 14 }}>Notes</div>
    <div style={{ position: 'absolute', left: 44, top: 210, width: 1110 }}>
      {['Pricing page: keep the free plan, move SSO to Team', 'Onboarding emails go out on day 1, 3 and 7'].map((line, i) => (
        <Arrive key={line} start={T.notes + i * 14}>
          <div style={{ fontSize: 30, padding: '18px 0', borderBottom: `1.5px solid ${RULE}` }}>{line}</div>
        </Arrive>
      ))}
    </div>
    <Arrive start={T.notes + 34} style={{ position: 'absolute', left: 44, top: 420, width: 760 }}>
      <div style={{ fontSize: 20, color: MUTED }}>Decision · Maya</div>
      <div style={{ fontSize: 34, fontWeight: 600, marginTop: 8 }}>
        <Mark start={T.decision} color="#D7F2E6">Ship the export button on Friday</Mark>
      </div>
    </Arrive>
  </div>
);

// The issue it files (600 x 720; smallest text 22 px): a narrow view, so it sits in the side-by-side composition.
const Issue: React.FC = () => {
  const filed = useStep(T.chips + 30, 10);
  return (
    <div style={{ ...ui, width: 600, height: 720, padding: 40, boxSizing: 'border-box' }}>
      <div style={{ fontSize: 22, color: MUTED }}>Linear · Product team</div>
      <div style={{ fontSize: 40, fontWeight: 650, marginTop: 16, lineHeight: 1.15, minHeight: 92 }}>
        <Typing text="Ship the export button" start={T.issue + 6} cps={16} caretColor={BRAND.accent} />
      </div>
      <div style={{ position: 'absolute', left: 40, top: 300, width: 520 }}>
        {['Due Friday', 'Owner: Maya', 'From: Weekly sync'].map((c, i) => (
          <Arrive key={c} start={T.chips + i * 6}>
            <div style={{ border: `1.5px solid ${RULE}`, borderRadius: 12, padding: '12px 18px', fontSize: 26, marginBottom: 14 }}>{c}</div>
          </Arrive>
        ))}
        <div style={{ marginTop: 26, fontSize: 28, fontWeight: 600, color: BRAND.accent, opacity: filed }}>Filed to Linear</div>
      </div>
    </div>
  );
};

// The closing state: this week's board with the issue on it (1200 x 520; smallest text 22 px).
const Board: React.FC = () => {
  const f = useCurrentFrame();
  const pressed = at(f, T.press, 6, ease.out) * (1 - at(f, T.press + 6, 8, ease.out));
  const shared = useStep(T.shared, 10);
  return (
    <div style={{ ...ui, width: 1200, height: 520, padding: 40, boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ fontSize: 32, fontWeight: 650 }}>This week</div>
        <div
          style={{
            fontSize: 24,
            fontWeight: 600,
            padding: '14px 26px',
            borderRadius: 14,
            border: `1.5px solid ${shared > 0.5 ? 'transparent' : RULE}`,
            background: shared > 0.5 ? '#D7F2E6' : '#fff',
            color: shared > 0.5 ? '#0B5C42' : BRAND.ink,
            transform: `scale(${1 - pressed * 0.05})`,
          }}
        >
          {shared > 0.5 ? '● Shared to #product' : 'Share the recap'}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 20, marginTop: 34 }}>
        {[
          ['Ship the export button', 'Due Friday · Maya'],
          ['Move SSO to the Team plan', 'Due next week · Ravi'],
        ].map(([title, meta], i) => (
          <Arrive key={title} start={T.board - 4 + i * 6} style={{ flex: 1 }}>
            <div style={{ border: `1.5px solid ${RULE}`, borderRadius: 20, padding: 32, height: 300, boxSizing: 'border-box', background: i ? '#fff' : '#F1F8F5' }}>
              <div style={{ fontSize: 22, color: MUTED }}>{meta}</div>
              <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: '-0.015em', marginTop: 22, lineHeight: 1.15 }}>{title}</div>
            </div>
          </Arrive>
        ))}
      </div>
    </div>
  );
};

// Tiles for the run: other real decisions, at least 30 px.
const Tile: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ ...ui, padding: 30, height: '100%', boxSizing: 'border-box', background: '#fff' }}>
    <div style={{ fontSize: 30, color: BRAND.accent, fontWeight: 600 }}>Decision</div>
    <div style={{ fontSize: 50, fontWeight: 600, marginTop: 16, lineHeight: 1.12 }}>{text}</div>
  </div>
);

export const Film: React.FC = () => {
  useBrandFont('Tidewell Sans', 'brand/tidewell-sans.woff2');
  // the decision row: the second focus, and where the result grows from
  const decisionFocus = { x: 20, y: 390, w: 800, h: 130 };
  const boardFocus = { x: 30, y: 24, w: 1130, h: 440 };
  return (
    <AbsoluteFill>
      <Ground color={BRAND.ground} light={{ x: 0.3, y: 0.2, amount: 0.03 }} />
      <Product
        w={1200}
        h={760}
        minText={20}
        ground={BRAND.ground}
        enter={-10}
        leave={T.result - 6}
        focus={[
          { at: 0, box: { x: 20, y: 20, w: 1000, h: 330 }, tilt: 4, speed: 8 },
          { at: T.decision - 14, box: decisionFocus, tilt: 6, turn: 4, speed: 9 },
        ]}
      >
        <Notes />
      </Product>
      <Result
        brand={BRAND}
        main="Ship the export button"
        sub="The decision from Monday's sync"
        enter={T.result}
        leave={T.issue - 8}
        from={onScreen({ x: 44, y: 455, w: 560, h: 44 }, decisionFocus, 20)}
        highlight="#D7F2E6"
      />
      <Product
        w={600}
        h={720}
        minText={22}
        ground={BRAND.ground}
        enter={T.issue - 4}
        leave={T.run - 10}
        stage={STAGE_RIGHT}
        focus={[
          { at: T.issue, box: { x: 20, y: 20, w: 560, h: 200 }, tilt: 4, turn: -6, speed: 8 },
          { at: T.chips - 10, box: { x: 20, y: 270, w: 560, h: 380 }, tilt: 3, turn: -7, speed: 10 },
        ]}
      >
        <Issue />
      </Product>
      <Line
        brand={BRAND}
        align="left"
        x={LEFT_LINE.x}
        width={LEFT_LINE.width}
        y={540}
        cues={[{ at: T.issue + 6, text: 'And files it where work happens', until: T.run - 14 }]}
      />
      <Run
        brand={BRAND}
        line="Every decision, from every meeting"
        enter={T.run}
        leave={T.board - 10}
        items={['Move SSO to the Team plan', 'Day 1, 3 and 7 emails', 'Retire the old dashboard', 'Hire a second designer', 'Price the API by seat', 'Ship dark mode'].map((t) => (
          <Tile key={t} text={t} />
        ))}
      />
      <Product w={1200} h={520} minText={22} ground={BRAND.ground} enter={T.board - 4} leave={T.lockup + 24} focus={[{ at: T.board, box: boardFocus, tilt: 3, turn: -3 }]}>
        <Board />
      </Product>
      <Line
        brand={BRAND}
        cues={[
          { at: T.open + 8, text: 'Meetings end with decisions' },
          { at: T.decision - 4, text: 'Tidewell catches every one', until: T.result - 10 },
          { at: T.board + 6, text: 'Ready before the next meeting' },
          { at: T.ask, text: 'What did your last meeting decide?', until: T.lockup + 4 },
        ]}
      />
      <Lockup
        brand={BRAND}
        at={T.lockup}
        from={onScreen({ x: 880, y: 36, w: 300, h: 64 }, boardFocus, 22)}
        mark="brand/tidewell-mark.svg"
        name="Tidewell"
        address="tidewell.app"
        offer="Free for teams of up to 10"
      />
    </AbsoluteFill>
  );
};

export const duration = T.end;
