// A worked example of a launch film on the stage (Tidewell, the meeting-notes product in the play's example.md).
// Read it for how the pieces fit; never reuse its words, data or timings. Your film follows ONE project of the real
// product from input to result.
//
// The shape of a launch film (40 to 75 s), so a viewer who has never heard of the product leaves knowing it:
//   1. the problem, in the viewer's words (a <Run> or <Line> with role="problem")
//   2. what it is, named, over the product working; who it is for (role="who")
//   3. how it works, in 3 steps (<Steps>)
//   4. four to six features, each a <Feature> (number, name, what it does, one line of how) over its own screen while
//      someone uses it: a <Cursor> clicks a real control, <Type> writes into a real field, rows <Arrive>
//   5. the outcome big (<Result>), grown out of the row it came from
//   6. the offer from the brand's own pricing (role="offer"), then the end card flooding out of the last object
//   <Score> last: the music bed and every sound the blocks placed (clicks, keys, ticks, whooshes, the reveal's hit).
//
// Screens: when a 2x capture shows the moment, use <Screen src=...> with focus boxes measured on the capture. Tidewell
// has none here, so each view is rebuilt at its own size as a <Product> (its smallest text passed as `minText`).
// Framing: every focus box holds whole elements (its edge runs between rows, never through a word). When one does
// not, the render stops and names the fix.
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { Ground, at, ease } from '../../kit';
import { Arrive, Brand, Count, Cursor, useCue, Feature, Line, Lockup, Mark, onScreen, Product, Result, Run, Score, Stage, STAGE_RIGHT, Steps, Type, useBrandFont, useStep } from './stage';

// The brand: its ground, ink and one accent from its design system; its own typeface from public/.
const BRAND: Brand = { ground: '#F4F6F5', ink: '#10201B', accent: '#127A5B', font: 'Tidewell Sans' };
const MUTED = '#4F605B';
const RULE = '#DCE3E0';

// One timeline: every scene reads its frames from here (30 fps).
const T = {
  run: 0, // 1 the problem: decisions that never left the meeting
  ask: 112,
  intro: 158, // 2 what it is, over the notes streaming in
  notes: 150,
  who: 222,
  steps: 296, // 3 how it works
  f1: 452, // 4 features: decisions
  decision: 520,
  result: 592, // 5 the decision, big
  f2: 672, // issues
  chips: 740,
  f3: 826, // recap
  sent: 908,
  f4: 980, // board
  press: 1060,
  shared: 1066,
  offer: 1134, // 6 the offer
  lockup: 1200,
  end: 1350,
} as const;

export const JOINS: ({ at: number; len: number } | number)[] = [
  { at: T.intro - 6, len: 16 },
  { at: T.steps - 6, len: 16 },
  { at: T.f1 - 6, len: 16 },
  { at: T.result - 6, len: 20 },
  { at: T.f2 - 8, len: 18 },
  { at: T.f3 - 6, len: 16 },
  { at: T.f4 - 8, len: 18 },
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
    {/* in the notes' own px: the cursor comes to the decision and pins it; the highlight follows the press */}
    <Cursor path={[{ at: T.decision - 34, x: 900, y: 300 }, { at: T.decision - 12, x: 560, y: 470, click: true }]} size={30} />
  </div>
);

// The issue it files (600 x 720; smallest text 22 px): a narrow view, so it sits in the side-by-side composition.
const Issue: React.FC = () => {
  const filed = useStep(T.chips + 30, 10);
  useCue(T.chips + 30, 'success'); // the issue is filed: the result landing
  return (
    <div style={{ ...ui, width: 600, height: 720, padding: 40, boxSizing: 'border-box' }}>
      <div style={{ fontSize: 22, color: MUTED }}>Linear · Product team</div>
      {/* the title field, as the issue form draws it: the field spans the form, so the shot is full while it types */}
      <div style={{ fontSize: 40, fontWeight: 650, marginTop: 16, lineHeight: 1.15, minHeight: 92, border: `2px solid ${BRAND.accent}`, borderRadius: 14, padding: '14px 20px', boxSizing: 'border-box' }}>
        <Type text="Ship the export button" start={T.f2 + 10} cps={16} caret={BRAND.accent} />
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

// The recap it writes (1200 x 600; smallest text 22 px): the counts climb, the cursor sends it.
const Recap: React.FC = () => {
  const f = useCurrentFrame();
  const sent = useStep(T.sent + 6, 10);
  const pressed = at(f, T.sent, 6, ease.out) * (1 - at(f, T.sent + 6, 8, ease.out));
  return (
    <div style={{ ...ui, width: 1200, height: 520, padding: 44, boxSizing: 'border-box', position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 22, color: MUTED }}>Recap · Weekly product sync</div>
          <div style={{ fontSize: 44, fontWeight: 650, letterSpacing: '-0.02em', marginTop: 10 }}>What we decided</div>
        </div>
        <div
          style={{
            fontSize: 26,
            fontWeight: 600,
            padding: '16px 28px',
            borderRadius: 14,
            background: sent > 0.5 ? '#D7F2E6' : BRAND.accent,
            color: sent > 0.5 ? '#0B5C42' : '#fff',
            transform: `scale(${1 - pressed * 0.05})`,
          }}
        >
          {sent > 0.5 ? '● Sent to 12 people' : 'Send recap'}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 20, marginTop: 40 }}>
        {[
          [3, 'decisions'],
          [5, 'action items'],
          [4, 'owners'],
        ].map(([n, label], i) => (
          <Arrive key={label as string} start={T.f3 + 8 + i * 8} style={{ flex: 1 }}>
            <div style={{ border: `1.5px solid ${RULE}`, borderRadius: 20, padding: 30, height: 250, boxSizing: 'border-box' }}>
              <div style={{ fontSize: 96, fontWeight: 650, letterSpacing: '-0.03em', color: BRAND.accent }}>
                <Count to={n as number} start={T.f3 + 18 + i * 8} dur={20} />
              </div>
              <div style={{ fontSize: 30, marginTop: 6 }}>{label}</div>
            </div>
          </Arrive>
        ))}
      </div>
      <Cursor path={[{ at: T.sent - 34, x: 600, y: 420 }, { at: T.sent - 8, x: 1040, y: 80, click: true }]} size={34} />
    </div>
  );
};

// The closing state: this week's board with the issue on it (1200 x 520; smallest text 22 px). The cursor presses
// "Share the recap" and the button turns into its shared state 6 frames after the press.
const Board: React.FC = () => {
  const f = useCurrentFrame();
  const pressed = at(f, T.press, 6, ease.out) * (1 - at(f, T.press + 6, 8, ease.out));
  const shared = useStep(T.shared, 10);
  return (
    <div style={{ ...ui, width: 1200, height: 520, padding: 40, boxSizing: 'border-box', position: 'relative' }}>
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
          {shared > 0.5 ? '● Shared to #product' : 'Share the board'}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 20, marginTop: 34 }}>
        {[
          ['Ship the export button', 'Due Friday · Maya'],
          ['Move SSO to the Team plan', 'Due next week · Ravi'],
        ].map(([title, meta], i) => (
          <Arrive key={title} start={T.f4 - 4 + i * 6} style={{ flex: 1 }}>
            <div style={{ border: `1.5px solid ${RULE}`, borderRadius: 20, padding: 32, height: 300, boxSizing: 'border-box', background: i ? '#fff' : '#F1F8F5' }}>
              <div style={{ fontSize: 22, color: MUTED }}>{meta}</div>
              <div style={{ fontSize: 44, fontWeight: 600, letterSpacing: '-0.015em', marginTop: 22, lineHeight: 1.15 }}>{title}</div>
            </div>
          </Arrive>
        ))}
      </div>
      {/* in the board's own px: travels from the cards to the button and presses it (the press lands at T.press) */}
      <Cursor path={[{ at: T.f4 + 30, x: 520, y: 330 }, { at: T.press - 8, x: 1040, y: 72, click: true }]} size={34} />
    </div>
  );
};

// Tiles for the opening run: decisions that never made it out of a meeting, at least 30 px.
const Tile: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ ...ui, padding: 30, height: '100%', boxSizing: 'border-box', background: '#fff' }}>
    <div style={{ fontSize: 30, color: MUTED, fontWeight: 600 }}>Decided · not done</div>
    <div style={{ fontSize: 50, fontWeight: 600, marginTop: 16, lineHeight: 1.12 }}>{text}</div>
  </div>
);

export const Film: React.FC = () => {
  useBrandFont('Tidewell Sans', 'brand/tidewell-sans.woff2');
  // the decision row: where the camera lands, and where the result grows from
  const decisionFocus = { x: 30, y: 316, w: 700, h: 188 };
  const boardFocus = { x: 30, y: 24, w: 1130, h: 440 };
  return (
    <Stage brand={BRAND} product="Tidewell">
      <Ground color={BRAND.ground} light={{ x: 0.3, y: 0.2, amount: 0.03 }} />

      {/* 1 the problem */}
      <Run
        brand={BRAND}
        line="Meetings end with decisions"
        role="problem"
        enter={T.run}
        leave={T.ask - 14}
        items={['Move SSO to the Team plan', 'Day 1, 3 and 7 emails', 'Retire the old dashboard', 'Hire a second designer', 'Price the API by seat', 'Ship dark mode', 'Freeze the 2.4 release', 'Pair on the billing bug'].map((t) => (
          <Tile key={t} text={t} />
        ))}
      />
      <Line brand={BRAND} y={540} size={84} cues={[{ at: T.ask, text: 'Then nobody remembers them', until: T.intro - 12, role: 'problem' }]} />

      {/* 2 what it is, for whom, over the notes streaming in */}
      <Product w={1200} h={760} minText={20} ground={BRAND.ground} enter={T.intro} leave={T.steps - 6} focus={[{ at: T.intro, box: { x: 20, y: 80, w: 1000, h: 430 }, speed: 8 }]}>
        <Notes />
      </Product>
      <Line
        brand={BRAND}
        cues={[
          { at: T.intro + 10, text: 'Tidewell turns meetings into decisions', until: T.who - 14 },
          { at: T.who, text: 'Meeting notes that act, for product teams', until: T.steps - 12, role: 'who' },
        ]}
      />

      {/* 3 how it works */}
      <Steps brand={BRAND} steps={['Record the meeting', 'Tidewell catches each decision', 'It lands where work happens']} enter={T.steps} leave={T.f1 - 8} every={38} />

      {/* 4 features, each over its own screen at work */}
      <Product
        w={1200}
        h={760}
        minText={20}
        ground={BRAND.ground}
        enter={T.f1}
        leave={T.result - 6}
        focus={[
          { at: T.f1, box: { x: 20, y: 80, w: 1000, h: 430 }, speed: 8 },
          { at: T.decision - 40, box: decisionFocus, tilt: 6, turn: 4, speed: 9 },
        ]}
      >
        <Notes />
      </Product>
      <Feature brand={BRAND} n={1} name="Decisions" line="Catches every decision as you talk" detail="With who decided and when" at={T.f1 + 12} until={T.result - 10} />

      {/* 5 the outcome, big */}
      <Result
        brand={BRAND}
        main="Ship the export button"
        sub="The decision from Monday's sync"
        enter={T.result}
        leave={T.f2 - 8}
        from={onScreen({ x: 44, y: 455, w: 560, h: 44 }, decisionFocus, 20)}
        highlight="#D7F2E6"
      />

      <Product
        w={600}
        h={720}
        minText={22}
        ground={BRAND.ground}
        enter={T.f2 - 4}
        leave={T.f3 - 8}
        stage={STAGE_RIGHT}
        focus={[
          { at: T.f2, box: { x: 20, y: 20, w: 560, h: 200 }, tilt: 4, turn: -6, speed: 8 },
          { at: T.chips - 10, box: { x: 20, y: 270, w: 560, h: 380 }, tilt: 3, turn: -7, speed: 10 },
        ]}
      >
        <Issue />
      </Product>
      <Feature brand={BRAND} n={2} name="Issues" line="Files each one where work happens" detail="Linear or Jira, with owner and due date" at={T.f2 + 12} until={T.f3 - 14} place="left" />

      <Product w={1200} h={520} minText={22} ground={BRAND.ground} enter={T.f3} leave={T.f4 - 12} focus={[{ at: T.f3, box: { x: 30, y: 24, w: 1130, h: 460 }, tilt: 3, turn: 3 }]}>
        <Recap />
      </Product>
      <Feature brand={BRAND} n={3} name="Recap" line="Writes the recap for you" detail="Sent to everyone who was there" at={T.f3 + 12} until={T.f4 - 12} />

      <Product w={1200} h={520} minText={22} ground={BRAND.ground} enter={T.f4 - 4} leave={T.lockup + 24} focus={[{ at: T.f4, box: boardFocus, tilt: 3, turn: -3 }]}>
        <Board />
      </Product>
      <Feature brand={BRAND} n={4} name="Weekly board" line="Keeps the week's plan in one place" detail="Every owner sees what is due" at={T.f4 + 12} until={T.offer - 12} />

      {/* 6 the offer, then the end card */}
      <Line brand={BRAND} cues={[{ at: T.offer, text: 'Free for teams of up to 10', until: T.lockup - 6, role: 'offer' }]} />
      <Lockup
        brand={BRAND}
        at={T.lockup}
        from={onScreen({ x: 880, y: 36, w: 300, h: 64 }, boardFocus, 22)}
        mark="brand/tidewell-mark.svg"
        name="Tidewell"
        address="tidewell.app"
        offer="Free for teams of up to 10"
      />
      {/* the bed: from cinetic's shortlist (`sfx.mjs shortlist`, `sfx.mjs music <id> --as bed`, `sfx.mjs fit` for startFrom) */}
      <Score music={{ src: 'music/bed.mp3', startFrom: 0, volume: 0.5 }} />
    </Stage>
  );
};

export const duration = T.end;
