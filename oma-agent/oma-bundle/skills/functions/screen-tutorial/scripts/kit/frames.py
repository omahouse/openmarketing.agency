"""Frame check: what the viewer sees and hears, step by step, with no person looking. qa.py runs it; it also runs alone.
usage: .venv/bin/python -I frames.py <video.mp4> <plan.json> [--render renders/<id>/<format>] [--json]
   -> <video>.frames.json and <video>.frames.jpg (the checked frames: red = a FAIL line, amber = a warn line); exit 1 on fail.
Reads the take log (.argo/<id>.input.json), the word times (.argo/<id>/words.json) and the render's camera.json + index.html.
Checks, per step:
 1. Voice vs action: the voice names a control before or while it is used, not after (voice_after_action_s <= 0.5).
 2. What the voice talks about stays in view and uncovered while the voice says it, and a zoom never holds on a target
    that a click has covered. Evidence: the take's DOM samples (log "seen", newer takes), else the video frames.
 3. The control in use is in the picture and not under a caption; on 9:16 it should be inside the safe box.
 4. 9:16 layout: the app (with a caption band beside it) fills at least 70 % of the safe box, no band of the safe box
    shows only the backdrop, and no text is cut at an edge of the app view.
 5. The step chip never sits on the app (a cut heading under a chip reads as a doubled heading).
 6. The intro title has left before the rising app card reaches it.
 7. Text colours reach their contrast on the backdrop and on the caption pill (from the render's camera.json).
 8. Read text size: the app's read text (the size of the controls the take uses) reaches about 22 px on 9:16 and 15 px
    on 16:9 (from the camera, no decode). A 9:16 video fails when the text is 2 px or more under it for a third of the
    steps; text 1-2 px under is a warn.
Carousel renders have no camera: only check 1 runs. Low cost: one decode pass at 4 fps, short side 720 px, gray,
and one of the first 3.6 s at 8 fps for the intro."""
import sys
if '--help' in sys.argv: print(__doc__); sys.exit(0)
import bisect, json, math, os, re, subprocess, sys
import numpy as np, cv2, difflib

# the tool paths setup.sh found (kit.env.json, e.g. OMA's own ffmpeg), and kit/bin (ffmpeg with a thread cap), first on PATH
KIT = os.path.dirname(os.path.abspath(__file__))
_kenv = json.load(open(os.path.join(KIT, 'kit.env.json'))) if os.path.exists(os.path.join(KIT, 'kit.env.json')) else {}
os.environ['PATH'] = os.pathsep.join([os.path.join(KIT, 'bin'), *_kenv.get('path', []), os.environ.get('PATH', '')])
args = sys.argv[1:]
flag = lambda n, d=None: args[args.index('--' + n) + 1] if '--' + n in args else d
vid, plan_path = args[0], args[1]
plan = json.load(open(plan_path)); pid = plan['id']; A = f'.argo/{pid}'
res = {'video': vid, 'checks': {}, 'fails': [], 'warns': []}
fail, warn = res['fails'].append, res['warns'].append
load = lambda p, d=None: json.load(open(p)) if os.path.exists(p) else d
log = json.load(open(f'.argo/{pid}.input.json'))
timing, words = load(f'{A}/.timing.json', {}), load(f'{A}/words.json', [])
speed = (load(f'{A}/speed.json', {}) or {}).get('ramps', [])
base = re.sub(r'(\.preview)?\.mp4$', '', os.path.basename(vid))
rdir = flag('render') or f"renders/{pid}/{base[len(pid) + 1:] if base.startswith(pid + '.') else base.rsplit('.', 1)[-1]}"
camj = load(f'{rdir}/camera.json')
probe = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', vid], capture_output=True, text=True).stdout)
VWID, VHEI, DUR = probe['streams'][0]['width'], probe['streams'][0]['height'], float(probe['format']['duration'])
def page_size():
    """The clean take's page, CSS px: the take log's view (newer takes), else the plan's `view`, else 1600x900."""
    v = log.get('view') or plan.get('view')
    if isinstance(v, str) and re.fullmatch(r'\d+x\d+', v): v = dict(zip(('w', 'h'), map(int, v.split('x'))))
    return (int(v['w']), int(v['h'])) if isinstance(v, dict) and v.get('w') and v.get('h') else (1600, 900)
VW, VH = page_size()

# ---------- clocks: log ms -> video s (median offset of the scene marks, as the camera does)
offs = sorted(timing[m['scene']] - m['t'] for m in log['marks'] if m['scene'] in timing)
off = camj['off'] if camj and 'off' in camj else (offs[len(offs) // 2] if offs else 0)
vt = lambda ms: (ms + off) / 1000
steps = plan['scenes'][1:]
step_no = {s['scene']: i + 1 for i, s in enumerate(steps)}
where = lambda sc: f'step {step_no.get(sc, 0)} "{sc}"'

# ---------- the plan's words, timed by the whisper words (the alignment of lib/captions.mjs)
norm = lambda w: re.sub(r"[^a-z0-9']", '', w.lower())
say_map = plan.get('say', {})
disp = []
for s in plan['scenes']:
    for w in (s.get('say') or '').split():
        bare = re.sub(r"[^\w'-]", '', w); sp = say_map.get(bare, say_map.get(bare.lower(), bare))
        # a respelled word ("say") is one heard word: the written word, its respelling or a close spelling of either
        toks = [norm(bare)] if sp != bare else [t for t in map(norm, re.split(r'[\s-]+', sp)) if t]
        disp.append({'w': w, 'scene': s['scene'], 'toks': toks, 'alt': {norm(bare), norm(sp)} if sp != bare else set()})
flat = [[t, i, None, None] for i, d in enumerate(disp) for t in d['toks']]
WN, j = [norm(w['w']) for w in words], 0
heard_as = lambda wn, f: wn == f[0] or (disp[f[1]]['alt'] and any(difflib.SequenceMatcher(None, wn, a).ratio() >= 0.8 for a in disp[f[1]]['alt']))
for f in flat:
    for k in range(j, min(len(WN), j + 6)):
        if heard_as(WN[k], f): f[2], f[3], j = words[k]['s'], words[k]['e'], k + 1; break
narr_end = words[-1]['e'] if words else 0
for i, f in enumerate(flat):
    if f[2] is None:
        a = i - 1
        while a >= 0 and flat[a][2] is None: a -= 1
        b = i + 1
        while b < len(flat) and flat[b][2] is None: b += 1
        t0 = flat[a][3] if a >= 0 else 0; t1 = flat[b][2] if b < len(flat) else narr_end; n = b - a
        f[2], f[3] = t0 + (t1 - t0) * (i - a) / n - 0.02, t0 + (t1 - t0) * (i - a + 1) / n - 0.04
for i, d in enumerate(disp):
    ts = [f for f in flat if f[1] == i]
    d['s'], d['e'] = (min(f[2] for f in ts), max(f[3] for f in ts)) if ts else (None, None)
said = {s['scene']: [d for d in disp if d['scene'] == s['scene'] and d['s'] is not None] for s in plan['scenes']} if words else {}

STOP = set('the a an to in on of and or for with your you it its is then from at by this that here there new all any each my our be are can now click select choose open press tap pick button'.split())
stem = lambda w: w[:-1] if len(w) > 4 and w.endswith('s') else w
tokens = lambda t: [norm(x) for x in re.split(r'[\s&/·-]+', t) if norm(x)]
def phrase(scene, name, after=0):
    """Where the voice talks about `name` in this step: the clause that names it -> {s, e, text, strong, i} or None.
    strong = the control's whole name is said; weak = one content word of it ("slide" for "Slide 1")."""
    ws = said.get(scene) or []; tw = [norm(d['w']) for d in ws]; nt = tokens(name)
    if not ws or not nt: return None
    hit, strong = None, True
    for lo in (after, 0):
        hit = next((i for i in range(lo, len(tw) - len(nt) + 1) if tw[i:i + len(nt)] == nt), None)
        if hit is not None: break
    if hit is None:
        strong, key = False, {stem(t) for t in nt if len(t) >= 4 and t not in STOP and not t.isdigit()}
        for lo in (after, 0):
            hit = next((i for i in range(lo, len(tw)) if stem(tw[i]) in key), None)
            if hit is not None: break
    if hit is None: return None
    a = hit
    while a > 0 and not re.search(r'[.,;:!?]$', ws[a - 1]['w']) and tw[a] != 'then': a -= 1
    b = hit
    while b < len(ws) - 1 and not re.search(r'[.,;:!?]$', ws[b]['w']): b += 1
    return {'s': ws[a]['s'], 'e': ws[b]['e'], 'text': ' '.join(d['w'] for d in ws[a:b + 1]).rstrip('.,;:!?'), 'strong': strong, 'i': a}

# ---------- the plan's actions, timed from the take log (LOG.acts in newer takes; else the logged events in order, per step)
q = {'click': [c for c in log['clicks'] if not (c.get('drag') or c.get('release') or c.get('upload') or c.get('double'))],
     'dblclick': [c for c in log['clicks'] if c.get('double')], 'upload': [c for c in log['clicks'] if c.get('upload')],
     'drag': [c for c in log['clicks'] if c.get('drag')], 'zoom': list(log['zooms']), 'typing': list(log['typing'])}
logacts = {(a['scene'], a['k']): a for a in log.get('acts', [])}
def take(kind, lo, hi):
    e = next((e for e in q[kind] if lo <= e.get('t', e.get('t0')) < hi), None)
    if e: q[kind].remove(e)
    return e
names = lambda t: (t or {}).get('name') or (t or {}).get('text') or (t or {}).get('label') or (t or {}).get('placeholder')  # what the voice may say
def what(t):  # how a fail line names a target
    t = t or {}
    return names(t) or t.get('testid') or (t.get('css') and f"css {t['css']}") or ('x' in t and f"point {t['x']},{t['y']}") or 'the page'
mk_ = [m['scene'] for m in log['marks']]
acts = []
for s in plan['scenes']:
    if s['scene'] not in mk_: continue
    i = mk_.index(s['scene']); lo, hi = log['marks'][i]['t'], (log['marks'][i + 1]['t'] if i + 1 < len(mk_) else 1e12)
    for k, a in enumerate(s.get('actions') or []):
        la = logacts.get((s['scene'], k)); wlo, whi = (la['t0'], la['t1'] + 1) if la else (lo, hi)
        d, t, box, tgt = a['do'], None, None, a.get('target') or a.get('from')
        if d in ('click', 'dblclick', 'upload', 'drag') or (d == 'type' and tgt):
            e = take(d if d in q else 'click', wlo, whi)
            if e: t, box = e['t'], ((e['x'] - e['w'] / 2, e['y'] - e['h'] / 2, e['w'], e['h']) if e.get('w') else (e['x'] - 60, e['y'] - 20, 120, 40))
            if d == 'type': ty = take('typing', wlo, whi); t = ty['t0'] if ty else t
        elif d == 'type':
            e = take('typing', wlo, whi)
            if e: t, box = e['t0'], (e['x'] - 100, e['y'] - 20, 200, 40)
            prev = next((b for b in reversed(acts) if b['scene'] == s['scene'] and b['do'] in ('click', 'type') and b['key']), None)
            if prev: tgt = json.loads(prev['key'])  # typing goes into the control the last click focused
        elif d == 'zoom':
            e = take('zoom', wlo, whi)
            if e and e.get('box'): t, b = e['t'], e['box']; box = (b['x'], b['y'], b['width'], b['height'])
        if la and la.get('box'): box = (la['box']['x'], la['box']['y'], la['box']['w'], la['box']['h'])
        acts.append({'scene': s['scene'], 'k': k, 'do': d, 't': vt(t) if t is not None else None, 'box': box, 'name': names(tgt), 'what': what(tgt) if tgt else None, 'text': a.get('text'),
                     'key': json.dumps(tgt, sort_keys=True) if tgt else None, 'hold': a.get('holdMs', 3000) / 1000 if d == 'zoom' else 0,
                     'look': d in ('zoom', 'hover'), 'change': d in ('click', 'dblclick', 'upload', 'drag', 'type', 'select', 'fill', 'press')})
def label(a):
    if a['do'] == 'type' and not a['what']: return f'typing of "{a["text"]}"'
    return {'zoom': 'zoom on', 'upload': 'file drop on', 'type': 'typing in', 'dblclick': 'double-click on'}.get(a['do'], a['do'] + ' on') + f' "{a["what"]}"'
timed = [a for a in acts if a['t'] is not None]
movers = lambda a, t0, t1: [b for b in timed if t0 < b['t'] < t1 and b['change'] and b['key'] != a['key']]

# ---------- what each action's words are, and when the thing they name must be on screen
after = {}
for a in timed:
    if not a['name']: continue
    a['ph'] = ph = phrase(a['scene'], a['name'], after.get(a['scene'], 0))
    if not ph: continue
    after[a['scene']] = ph['i']
    own = [b for b in timed if b['t'] > a['t'] + 0.05 and b['key'] == a['key'] and b['change']]
    # a look target (zoom, hover) or a control named before it is used must stay visible until the words end or it is used
    if a['look'] or (a['change'] and ph['e'] < a['t']):
        a['win'] = (ph['s'], min(ph['e'], own[0]['t'] if own else ph['e']))

# ---------- camera + layout (styled renders only)
L = CAM = None
if camj:
    L = camj.get('layout') or json.loads(subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib', 'layout.mjs'), camj['format']], capture_output=True, text=True).stdout or 'null')
    html = open(f'{rdir}/index.html').read() if os.path.exists(f'{rdir}/index.html') else ''
    m = re.search(r'^const CAM = (\[.*?\]);$', html, re.M)
    CAM = json.loads(m.group(1)) if m else None
    if L and not all(k in L for k in ('intro', 'capStyle', 'chip')):  # a render from an older kit: the rest from the format
        L = {**(json.loads(subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib', 'layout.mjs'), camj['format']], capture_output=True, text=True).stdout or '{}')), **L}
CAMOK = bool(L and CAM and not L.get('tilt'))
FPS = 4; snap = lambda t: round(t * FPS) / FPS
frames = {}
if CAMOK:
    W, H, C, CH = L['W'], L['H'], L['card'], L['chrome']
    camT = [c[0] for c in CAM]
    T_IN, T_OUT = 3.6, camj.get('D', DUR) - 3.3  # the intro and the outro move the whole rig: check the steps only
    def view(t):
        """-> (origin, scale, port): output px = origin + scale * page px; port = the visible app rect in output px."""
        x, y, s = CAM[max(0, bisect.bisect_right(camT, t) - 1)][1:]
        if L['mode'] == 'card':
            o = (C['x'] + x, C['y'] + y + s * CH); m_ = s * C['w'] / VW; p = (o[0], o[1], o[0] + s * C['w'], o[1] + s * C['h'])
        else:
            o = (C['x'] + x, C['y'] + CH + y); m_ = s; p = (C['x'], C['y'] + CH, C['x'] + C['w'], C['y'] + CH + C['h'])
        return o, m_, (max(0, p[0]), max(0, p[1]), min(W, p[2]), min(H, p[3]))
    def window(t):  # the part of the page in view, page px
        o, m_, p = view(t); return ((p[0] - o[0]) / m_, (p[1] - o[1]) / m_, (p[2] - o[0]) / m_, (p[3] - o[1]) / m_)
    def to_out(t, b):
        o, m_, _ = view(t); return (o[0] + m_ * b[0], o[1] + m_ * b[1], o[0] + m_ * (b[0] + b[2]), o[1] + m_ * (b[1] + b[3]))
    kb = C['w'] / VW if L['mode'] == 'card' else (max if L['fit'] == 'cover' else min)(C['w'] / VW, C['h'] / VH)
    zoom_at = lambda t: view(t)[1] / kb
    inter = lambda a, b: max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    area = lambda r: max(0, r[2] - r[0]) * max(0, r[3] - r[1])
    def occluders(t):
        """What is drawn over the app at t (output px): the caption (estimated from its text), the step chip, the speed badge."""
        r, cb, cf = [], L.get('captions'), L.get('capFont')
        for g in camj.get('groups', []):
            gb = g.get('box') or cb  # a caption moved off the control in use has its own box (studio.mjs)
            if gb and cf and g['s'] - 0.1 <= t <= g['e'] + 0.1:
                tw = len(g['text']) * 0.56 * cf['fs']; lines = max(1, math.ceil(tw / max(1, gb['w'] - cf['pad'])))
                w = min(gb['w'], tw + cf['pad']) * 1.1; h = min(gb['h'], lines * cf['fs'] * cf['lh'] + cf['pad'] / 2) * 1.1
                cx, cy = gb['x'] + gb['w'] / 2, gb['y'] + gb['h'] / 2; r.append(('caption', (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)))
        vert = H > W; ch_ = chip_at(t)
        if ch_: r.append(('chip', ch_))
        for sp in speed:
            if sp['a'] - 0.1 <= t <= sp['b'] + 0.6:
                rx = C['x'] + C['w'] - 24; r.append(('badge', (rx - (360 if vert else 280), C['y'] + 20, rx + 4, C['y'] + (90 if vert else 74))))
        return r
    # the step chips: when each shows, and its box (its width follows its text, as in studio.mjs)
    cp, chip_steps = L.get('chip'), []
    if cp and not L.get('host'):
        for s_ in plan['scenes']:
            c_ = s_.get('chip')
            if not c_ or s_['scene'] not in timing: continue
            m_ = re.match(r'^(Step\s*\d+|Tip|Done)', c_, re.I); tag = m_.group(0) if m_ else ''
            w_ = (52 + 11.5 * len(tag) + 12.5 * len(re.sub(r'^(Step\s*\d+|Tip|Done)\s*·\s*', '', c_, flags=re.I))) * (1.22 if H > W else 1)
            x_ = cp['x'] if 'x' in cp else cp['right'] - w_
            chip_steps.append((timing[s_['scene']] / 1000, (x_, cp['y'], x_ + w_, cp['y'] + cp['h'])))
    chip_off = camj.get('chipHidden') or []
    vw_ = L['view']; rest_view = (vw_['x'], vw_['y'], vw_['x'] + vw_['w'], vw_['y'] + vw_['h'])
    chip_on_app_by_design = any(inter(b, rest_view) > 0.3 * area(b) for _, b in chip_steps)  # e.g. vertical-follow: the app fills the frame
    def chip_at(t):
        cur = [b for t0, b in chip_steps if t0 <= t]
        if not cur or t > narr_end + 0.3 or any(a_ <= t <= b_ + 0.25 for a_, b_ in chip_off): return None
        return cur[-1]
    # the frames the checks need
    need = set()
    def want(t):
        t = snap(t)
        if T_IN <= t <= T_OUT: need.add(t)
        return t
    for a in timed:
        if not a['box']: continue
        nx = movers(a, a['t'] + 0.05, 1e9)
        a['ref'] = want(min(a['t'] + 0.45, nx[0]['t'] + 0.25) if nx else a['t'] + 0.45)  # how it looks when surely on screen
        if a['change']: a['tc'] = want(a['t'] + 0.15)
        mw = a.get('win') and a['look'] and next(iter(movers(a, a['win'][0] - 0.2, a['win'][1] - 0.3)), None)
        if mw: a['wt'] = sorted({want(t) for t in (mw['t'] + 0.6, a['win'][1] - 0.15) if a['ref'] < t <= a['win'][1]})  # after another action changed the screen
        if a['do'] == 'zoom':
            mv = movers(a, a['t'] + 0.05, a['t'] + a['hold'] - 0.4)
            if mv: a['hold_mover'], a['hold_t'] = mv[0], want(min(a['t'] + a['hold'] - 0.2, mv[0]['t'] + 1.0))

    # ---------- one decode pass: keep the needed frames; sample the 9:16 layout and the app edges at 2 fps
    sa = min(1.0, 720 / min(VWID, VHEI)); AW, AH = int(VWID * sa) // 2 * 2, int(VHEI * sa) // 2 * 2; k_ = AW / W  # output px -> analysis px
    safe = L.get('safe'); rows_empty, fill, app_fill, cut_hits, chip_hits = None, [], [], {'left': [], 'right': [], 'top': [], 'bottom': []}, []
    cbx = L.get('captions'); band_boxes = [(cbx['x'], cbx['y'], cbx['x'] + cbx['w'], cbx['y'] + cbx['h'])] if cbx and L.get('capStyle') in ('band-top', 'big-low') else []
    def cut_text(g):
        """Text-like ink that touches the left edge of a gray strip (a word cut by the edge) -> [its heights, output px].
        Text = a run of glyphs: several ink runs per row, unlike a line, an arrow or a box edge."""
        hs = []
        for ink in (cv2.adaptiveThreshold(g, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 21, 22),
                    cv2.adaptiveThreshold(g, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY, 21, -22)):
            bw = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (max(3, round(9 * k_)), 1)))
            _, lab, st, _ = cv2.connectedComponentsWithStats(bw, connectivity=8)
            for i, (x, y, w, h, ar) in enumerate(st[1:], 1):
                if not (x <= 1 and 12 * k_ <= h <= 110 * k_ and w >= max(4, 0.6 * h) and 0.2 <= ar / (w * h) <= 0.85): continue
                part = (ink[y:y + h, x:x + w] > 0) & (lab[y:y + h, x:x + w] == i)
                runs = (np.diff(part.astype(np.int8), axis=1) == 1).sum(axis=1) + part[:, 0]
                if runs[runs > 0].mean() >= 1.6: hs.append(h / k_)
        return hs
    def cut_text_h(g):
        """Text cut by the top edge of a gray strip -> [the heights left in view, output px]: ink as wide as a few letters
        that touches the edge, whose rows cross several glyph stems (unlike a rule, a border or a box edge)."""
        hs = []
        for ink in (cv2.adaptiveThreshold(g, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 21, 22),
                    cv2.adaptiveThreshold(g, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY, 21, -22)):
            bw = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (max(3, round(9 * k_)), 1)))
            _, lab, st, _ = cv2.connectedComponentsWithStats(bw, connectivity=8)
            for i, (x, y, w, h, ar) in enumerate(st[1:], 1):
                if not (y <= 1 and 6 * k_ <= h <= 110 * k_ and w >= max(12 * k_, 1.5 * h) and 0.15 <= ar / (w * h) <= 0.85): continue
                part = (ink[y:y + h, x:x + w] > 0) & (lab[y:y + h, x:x + w] == i)
                runs = (np.diff(part.astype(np.int8), axis=1) == 1).sum(axis=1) + part[:, 0]
                if runs[runs > 0].mean() >= 2.0: hs.append(h / k_)
        return hs
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-threads', '2', '-i', vid, '-vf', f'fps={FPS},scale={AW}:{AH},format=gray', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
    fi = 0
    while True:
        buf = p.stdout.read(AW * AH)
        if len(buf) < AW * AH: break
        t = fi / FPS; fi += 1
        if not T_IN <= t <= T_OUT: continue
        g = np.frombuffer(buf, np.uint8).reshape(AH, AW)
        if t in need: frames[t] = g.copy()
        if fi % 2: continue
        o, m_, port = view(t); win = window(t)
        if safe:
            sb = (safe['x'], safe['y'], safe['x'] + safe['w'], safe['y'] + safe['h']); used = np.zeros((safe['h'] // 8, safe['w'] // 8), bool)
            for b in [port] + band_boxes:  # the app view, and a caption band beside it (band-top, big-low)
                used[max(0, int((b[1] - sb[1]) / 8)):max(0, int((b[3] - sb[1]) / 8)), max(0, int((b[0] - sb[0]) / 8)):max(0, int((b[2] - sb[0]) / 8))] = True
            fill.append(float(used.mean())); app_fill.append(inter(port, sb) / area(sb))
            gm = np.abs(cv2.Sobel(g, cv2.CV_16S, 1, 0)) + np.abs(cv2.Sobel(g, cv2.CV_16S, 0, 1))
            e = ((gm > 60).mean(axis=1) < 0.004).astype(int); e[max(0, int(port[1] * k_)):max(0, int(port[3] * k_))] = 0  # a blank part of the app is not backdrop
            rows_empty = e if rows_empty is None else rows_empty + e
        oc = occluders(t); y0, y1 = int((port[1] + 36) * k_), int((port[3] - 36) * k_); sw = max(8, int(120 * k_))
        for side in ('left', 'right'):
            if (win[0] if side == 'left' else VW - win[2]) < 6: continue  # the page is not cut on this side
            x0 = max(0, int(port[0] * k_) if side == 'left' else int(port[2] * k_) - sw)
            strip = g[y0:y1, x0:x0 + sw].copy()
            if strip.size == 0: continue
            for _, r in oc:  # blank what is drawn over the app
                if r[0] * k_ < x0 + sw and r[2] * k_ > x0: strip[max(0, int(r[1] * k_) - y0):max(0, int(r[3] * k_) - y0), :] = int(np.median(strip))
            hs = cut_text(strip if side == 'left' else strip[:, ::-1])
            if hs: cut_hits[side].append((t, max(hs), round(zoom_at(t), 2)))
        for side in ('top', 'bottom'):
            if (win[1] if side == 'top' else VH - win[3]) < 6: continue  # the page is not cut on this side
            sh_ = max(8, int(70 * k_)); xa, xb = int((port[0] + 36) * k_), int((port[2] - 36) * k_)
            y0_ = max(0, int(port[1] * k_) if side == 'top' else int(port[3] * k_) - sh_)
            strip = g[y0_:y0_ + sh_, xa:xb].copy()
            if strip.shape[0] < 8 or strip.shape[1] < 40: continue
            for _, r in oc:  # blank what is drawn over the app
                if r[1] * k_ < y0_ + sh_ and r[3] * k_ > y0_: strip[:, max(0, int(r[0] * k_) - xa):max(0, int(r[2] * k_) - xa)] = int(np.median(strip))
            hs = cut_text_h(strip if side == 'top' else strip[::-1])
            if hs: cut_hits[side].append((t, max(hs), round(zoom_at(t), 2)))
        ch_ = chip_at(t)
        if ch_ and not chip_on_app_by_design and inter(ch_, port) > 0.3 * area(ch_): chip_hits.append(t)
    p.wait()

    # ---------- the intro: the title must be gone before the rising app card reaches it
    intro_hits = []
    if L.get('intro') in ('tilt-rise', 'hook-band') and not L.get('host'):
        IF = 8; q = subprocess.run(['ffmpeg', '-v', 'error', '-threads', '2', '-t', '3.6', '-i', vid, '-vf', f'fps={IF},scale={AW}:{AH},format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
        fr_ = [np.frombuffer(q[i:i + AW * AH], np.uint8).reshape(AH, AW) for i in range(0, len(q) - AW * AH + 1, AW * AH)]
        def card_top(g, ref=None):
            """The app card's top edge: the topmost row with a horizontal edge across 40 % of the frame and, against the empty
            backdrop of the first frame (ref), a solid changed block under it. A line of title letters has the edge, not the block."""
            e = (np.abs(cv2.Sobel(g, cv2.CV_16S, 0, 1, ksize=3)) > 60).astype(np.uint8)
            e = cv2.morphologyEx(e, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (15, 1)))
            for y in range(int(0.06 * AH), AH - 14):
                row = np.concatenate(([0], e[y], [0])); d = np.diff(row.astype(np.int8)); st_, en_ = np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]
                if not len(st_) or (en_ - st_).max() < 0.4 * AW: continue
                j = int(np.argmax(en_ - st_)); xa_, xb_ = st_[j], en_[j]
                if ref is None or (cv2.absdiff(g[y + 3:y + 13, xa_:xb_], ref[y + 3:y + 13, xa_:xb_]) > 30).mean() >= 0.85: return y
            return None
        if len(fr_) > 20 and (peek := card_top(fr_[0])) is not None:
            f0 = fr_[0]; tops = [peek] + [card_top(g_, f0) for g_ in fr_[1:]]
            def title_ink(i):  # what changed from the empty first frame, above the card in that frame
                m_ = (cv2.absdiff(fr_[i], f0) > 35).astype(np.uint8); m_[max(0, (tops[i] or peek) - 4):] = 0; return m_
            full = max(range(int(0.6 * IF), int(1.6 * IF) + 1), key=lambda i: int(title_ink(i).sum()))  # the title at its fullest
            m0 = title_ink(full); n0 = int(m0.sum())
            if n0 > 400:
                ys, xs = np.nonzero(m0); tb = (xs.min(), ys.min(), xs.max(), ys.max())
                prev = tops[full] or peek
                for i in range(full + 1, len(fr_)):
                    ct = tops[i]
                    if ct is None or ct > prev + 6 or ct <= tb[1]: break  # the edge is lost, or the card covers the whole title area
                    prev = ct
                    if (tb[3] - ct) / k_ < 8: continue  # the card is still below the title
                    vis = int(title_ink(i)[max(0, tb[1] - int(140 * k_)):tb[3], tb[0]:tb[2] + 1].sum()) / n0
                    if vis > 0.25: intro_hits.append((i / IF, round((tb[3] - ct) / k_)))

    def crop(t, b):
        """Gray crop of page box b at t, 128 px wide, and the mask of what is not drawn over it."""
        g = frames.get(t)
        if g is None: return None, None
        r = to_out(t, b); x0, y0, x1, y1 = [int(round(v * k_)) for v in r]
        if x1 - x0 < 6 or y1 - y0 < 4: return None, None
        cw = 128; chh = max(16, min(128, round(cw * b[3] / max(1, b[2]))))
        im = cv2.resize(g[max(0, y0):y1, max(0, x0):x1], (cw, chh), interpolation=cv2.INTER_AREA)
        mk = np.ones((chh, cw), np.uint8)
        for _, o_ in occluders(t):
            fx0, fy0 = (o_[0] - r[0]) / (r[2] - r[0]) * cw, (o_[1] - r[1]) / (r[3] - r[1]) * chh
            fx1, fy1 = (o_[2] - r[0]) / (r[2] - r[0]) * cw, (o_[3] - r[1]) / (r[3] - r[1]) * chh
            mk[max(0, int(fy0)):max(0, math.ceil(fy1)), max(0, int(fx0)):max(0, math.ceil(fx1))] = 0
        return cv2.GaussianBlur(im, (5, 5), 0).astype(np.int16), mk
    def visible(a, t):
        """Is the action's target in view and uncovered at t, compared with how it looked at a['ref']? -> (True|False|None, why)"""
        bx = a['box']
        if t not in frames or a.get('ref') not in frames: return None, ''
        w1, w2 = window(a['ref']), window(t); br = (bx[0], bx[1], bx[0] + bx[2], bx[1] + bx[3])
        if inter(br, w2) < 0.3 * min(area(br), area(w2)): return False, 'out of the picture'
        cb = (max(br[0], w1[0], w2[0]), max(br[1], w1[1], w2[1]), min(br[2], w1[2], w2[2]), min(br[3], w1[3], w2[3]))
        if area(cb) < min(0.5 * area(br), 6000): return None, ''  # a big target may not fit the view: compare the part in view both times
        cbx = (cb[0], cb[1], cb[2] - cb[0], cb[3] - cb[1])
        i1, m1 = crop(a['ref'], cbx); i2, m2 = crop(t, cbx)
        if i1 is None or i2 is None: return None, ''
        mk = (m1 & m2).astype(bool)
        if mk.mean() < 0.4: return None, ''
        d = float(np.abs(i1 - i2)[mk].mean()); lum = float(i2[mk].mean()) / max(1.0, float(i1[mk].mean()))
        a.setdefault('diffs', {})[t] = round(d, 1)
        return (False, 'covered') if d > 24 or lum < 0.8 else (True, '')

# ---------- DOM evidence (newer takes): was the target on top between t0 and t1? -> (ok, first time it was not) or None
seen = [(vt(e['t']), e['scene'], e['on']) for e in log.get('seen', [])]
def dom_on(a, t0, t1):
    ss = [(t, on[str(a['k'])]) for t, sc, on in seen if sc == a['scene'] and str(a['k']) in on]
    states = ([(t0, v) for t, v in ss if t <= t0][-1:]) + [(t, v) for t, v in ss if t0 < t <= t1]
    if not states: return None
    off_at = next((t for t, v in states if not v), None)
    return (off_at is None, off_at)

# ---------- 1 + 2: voice vs action, and what the voice names stays on screen
lags, vva, marks_bad = {}, [], []  # (t, scene, 'FAIL' | 'warn')
FIX_KEEP = 'Fix: keep it on screen until the sentence ends (add a wait before the next action, or split the step).'
for a in timed:
    ph = a.get('ph')
    if not ph: continue
    if a['change']:
        lag = round(ph['s'] - a['t'], 2)
        vva.append({'step': a['scene'], 'action': label(a), 'at_s': round(a['t'], 2), 'words': ph['text'], 'words_s': round(ph['s'], 2), 'lag_s': lag, 'match': 'name' if ph['strong'] else 'word'})
        lags[a['scene']] = max(lags.get(a['scene'], -99), lag)
        if lag > 0.5:
            (fail if ph['strong'] else warn)(f'{where(a["scene"])}: the voice says "{ph["text"]}" at {ph["s"]:.1f} s, {lag:.1f} s after the {label(a)} ({a["t"]:.1f} s). '
                f'The viewer sees it happen before hearing it. Fix: add {{"do": "wait", "ms": {int(round((lag - 0.2) * 10)) * 100}}} before that action, or say it earlier in the line.')
            if ph['strong']: marks_bad.append((a['t'] + 0.4, a['scene'], 'FAIL'))
        elif a['t'] > ph['e'] + 3.0:
            warn(f'{where(a["scene"])}: the voice names "{a["name"]}" {a["t"] - ph["e"]:.1f} s before the {label(a)}; the viewer waits.')
    if not a.get('win') or a['win'][1] - a['win'][0] < 0.3: continue
    t0, t1 = a['win']; mv = next(iter(movers(a, t0 - 0.2, t1 - 0.3)), None)
    said_txt = f'the voice says "{ph["text"]}" ({ph["s"]:.1f}-{ph["e"]:.1f} s), but'
    by = f' (after the {label(mv)} at {mv["t"]:.1f} s)' if mv else ''
    dom = dom_on(a, max(t0, a['t']), t1)
    if dom is not None:
        if not dom[0]: fail(f'{where(a["scene"])}: {said_txt} "{a["name"]}" is covered or gone from {dom[1]:.1f} s{by}. {FIX_KEEP}'); marks_bad.append((dom[1] + 0.3, a['scene'], 'FAIL'))
        continue
    if CAMOK and a.get('wt'):
        bad = next(((t, why) for t in a['wt'] for ok, why in [visible(a, t)] if ok is False), None)
        if bad:
            sure = ph['strong'] or bad[1] == 'out of the picture' or a.get('diffs', {}).get(bad[0], 0) > 40
            (fail if sure else warn)(f'{where(a["scene"])}: {said_txt} at {bad[0]:.1f} s "{a["name"]}" is {bad[1]}{by}. {FIX_KEEP}')
            marks_bad.append((bad[0], a['scene'], 'FAIL' if sure else 'warn')); continue
    if mv and a['look']: warn(f'{where(a["scene"])}: the {label(mv)} at {mv["t"]:.1f} s comes while the voice still says "{ph["text"]}" (until {ph["e"]:.1f} s); check that "{a["name"]}" stays in view.')
res['checks']['voice_after_action_s'] = {k: round(v, 2) for k, v in lags.items()}
res['checks']['voice_vs_action'] = vva

# ---------- 2b + 3 + 4: zoom holds, the control in use, the 9:16 layout
if CAMOK:
    for a in timed:
        if not a.get('hold_mover'): continue
        mv, end = a['hold_mover'], a['t'] + a['hold']
        dom = dom_on(a, mv['t'], end); ok = dom[0] if dom is not None else visible(a, a['hold_t'])[0]
        msg = f'{where(a["scene"])}: the {label(a)} holds until {end:.1f} s, but the {label(mv)} at {mv["t"]:.1f} s changes the screen inside it'
        if ok is False:
            fail(msg + '; the zoom then shows a covered page. Fix: add a wait after the zoom so the next action comes after it, or end the zoom earlier (holdMs).')
            marks_bad.append((a['hold_t'], a['scene'], 'FAIL'))
        elif ok is None: warn(msg + '; check the zoom frames.')
    for a in timed:
        if a.get('tc') not in frames or not a['box']: continue
        t = a['tc']; r = to_out(t, a['box']); port = view(t)[2]; cx, cy = (r[0] + r[2]) / 2, (r[1] + r[3]) / 2
        if not (port[0] <= cx <= port[2] and port[1] <= cy <= port[3]):
            fail(f'{where(a["scene"])}: the {label(a)} at {a["t"]:.1f} s happens outside the picture. Fix: zoom less or aim the camera at it.'); marks_bad.append((t, a['scene'], 'FAIL')); continue
        if max((inter(r, o_) for kind, o_ in occluders(t) if kind == 'caption'), default=0) > 0.25 * area(r):
            fail(f'{where(a["scene"])}: the caption covers "{a["what"]}" when it is used ({a["t"]:.1f} s). Fix: zoom less or aim higher, so the control stays above the caption.')
            marks_bad.append((t, a['scene'], 'FAIL'))
        if safe and not (safe['x'] <= cx <= safe['x'] + safe['w'] and safe['y'] <= cy <= safe['y'] + safe['h']):
            warn(f'{where(a["scene"])}: the {label(a)} at {a["t"]:.1f} s is outside the 9:16 safe box (x 65-888, y 288-1248), where app buttons may cover it.')
    if safe:
        fr = float(np.median(fill)) if fill else 0; res['checks']['content_fill_of_safe_box'] = round(fr, 2)
        res['checks']['app_fill_of_safe_box'] = round(float(np.median(app_fill)), 2) if app_fill else 0
        bands = []  # bands of rows that show only the backdrop in most frames, longest first
        if rows_empty is not None:
            empty = list(rows_empty >= 0.8 * max(1, len(fill))) + [False]; s0 = None
            for i, e in enumerate(empty):
                if e and s0 is None: s0 = i
                if not e and s0 is not None: bands.append((s0 / k_, i / k_)); s0 = None
            bands = sorted([b for b in bands if b[1] - b[0] >= 0.12 * H], key=lambda b: b[0] - b[1])
            if bands: res['checks']['empty_band_px'] = [round(bands[0][0]), round(bands[0][1])]
        sy0, sy1 = safe['y'], safe['y'] + safe['h']
        inside = [b for b in bands if min(b[1], sy1) - max(b[0], sy0) >= 0.08 * H]
        say_band = lambda b: f'y {b[0]:.0f}-{b[1]:.0f} ({(b[1] - b[0]) / H:.0%} of the frame) shows only the backdrop'
        if fr < 0.70 or inside:
            fail(f'layout: the app fills {fr:.0%} of the 9:16 safe box (want at least 70 %){"; " + say_band((inside or bands)[0]) if (inside or bands) else ""}. '
                 'Fix: a format whose app view fills the safe box (vertical-follow), or a taller app card.')
        elif bands: warn(f'layout: {say_band(bands[0])}, under the safe box where the platform draws its own text; fine on TikTok, plain elsewhere.')
    for side, hits in cut_hits.items():
        if not hits: continue
        spans, cur = [], [hits[0]]
        for h in hits[1:]:
            if h[0] - cur[-1][0] <= 0.6: cur.append(h)
            else: spans.append(cur); cur = [h]
        spans.append(cur)
        spans = [s for s in spans if len(s) >= 2]
        res['checks'][f'text_cut_{side}'] = [[s[0][0], s[-1][0], round(max(h[1] for h in s))] for s in spans]
        big = [s for s in spans if max(h[1] for h in s) >= 16 and s[-1][0] - s[0][0] >= 1.0]  # a cut that stays at least 1 s
        if big:
            (fail if H > W else warn)(f'layout: text is cut at the {side} edge of the app view at {", ".join(f"{s[0][0]:.1f}-{s[-1][0]:.1f} s" for s in big[:4])}. '
                                      'Fix: zoom less there, or aim the zoom so whole lines stay in view.')
            marks_bad.extend((s[0][0] + 0.25, '', 'FAIL' if H > W else 'warn') for s in big[:3])
    if chip_hits:
        spans, cur = [], [chip_hits[0]]
        for t in chip_hits[1:]:
            if t - cur[-1] <= 0.6: cur.append(t)
            else: spans.append(cur); cur = [t]
        spans = [s for s in spans + [cur] if s[-1] - s[0] >= 0.5]
        if spans:
            res['checks']['chip_on_app'] = [[s[0], s[-1]] for s in spans]
            fail(f'layout: the step chip sits on the app at {", ".join(f"{s[0]:.1f}-{s[-1]:.1f} s" for s in spans[:4])}, over the app\'s own text (a heading under a chip reads as doubled). '
                 'Fix: render again with this kit (studio.mjs hides the chip while a zoom covers its spot), or zoom less there.')
            marks_bad.extend((s[0] + 0.25, '', 'FAIL') for s in spans[:2])
    if intro_hits:
        res['checks']['intro_title_covered'] = intro_hits
        fail(f'intro: the app card covers up to {max(h[1] for h in intro_hits)} px of the title at {intro_hits[0][0]:.2f}-{intro_hits[-1][0]:.2f} s while the title is still on screen. '
             'Fix: render again with this kit (the title leaves before the card rises, or sits above it), or shorten the title.')
        marks_bad.append((intro_hits[len(intro_hits) // 2][0], '', 'FAIL'))
elif not camj:
    warn(f'frame checks skipped: no camera.json in {rdir} (a carousel, or not a studio render); only voice vs action ran')
# ---------- 8: read text size. The take log has the font size of each control it clicks or types into; the camera
# says how big a page px is in the output at each moment. A desktop page shown whole in a 9:16 frame reads at 9-15 px.
# The rule is "about" 22 px (9:16) / 15 px (16:9): text clearly under it (2 px or more) for a third of the steps fails a
# 9:16 video; text just under it (1-2 px, the same on a phone) is a warn.
if CAMOK:
    fs_ = sorted(c['fs'] for c in log.get('clicks', []) + log.get('typing', []) if c.get('fs'))
    if fs_:
        read_fs = fs_[int(0.25 * (len(fs_) - 1))]  # the same read size as studio.mjs (a small label is not the read text)
        need_px = 22 if H > W else 15
        px = [read_fs * view(i / FPS)[1] for i in range(int(T_IN * FPS), int(T_OUT * FPS))]
        if px:
            px_s = sorted(px); med = px_s[len(px_s) // 2]
            small = sum(p_ < need_px - 2 for p_ in px) / len(px)     # clearly small
            under = sum(p_ < need_px - 1 for p_ in px) / len(px)     # just under
            res['checks']['read_text_px'] = {'median': round(med, 1), 'low': round(px_s[len(px_s) // 10], 1), 'small_share': round(small, 2), 'under_share': round(under, 2), 'want': need_px}
            if H > W and small > 0.34:
                fail(f'layout: the app\'s text is under {need_px - 2} px for {small:.0%} of the steps (median {med:.0f} px, want about {need_px} px). '
                     'Fix: record this video at a narrow page when the app reflows (plan "view": {"w": 600, "h": 850}, see SKILL.md, 9:16 from a wide app), or a format that zooms closer (vertical-follow).')
            elif under > 0.34 or (H > W and under > 0.1):
                warn(f'layout: the app\'s text is under {need_px - 1} px for {under:.0%} of the steps (median {med:.0f} px, want about {need_px} px). '
                     'Fix when cheap: a zoom action on the steps where the voice names small text.')

# ---------- 7: text colours (studio.mjs records the lowest contrast of each kind of text in camera.json)
if camj and camj.get('contrast') and L:
    style = L.get('capStyle'); need_c = {'title': 3.0, 'kicker': 3.0, 'subtitle': 3.0}
    if style in ('band', 'under-card', 'overlay'): need_c.update(caption=4.5, caption_highlight=4.5, caption_next=4.5)
    if style in ('big', 'big-low'): need_c.update(big_highlight=4.5)
    if style == 'band-top': need_c.update(band_next=3.0)
    if L.get('host'): need_c = {k: v for k, v in need_c.items() if k.startswith('big')}
    if 'caption_box' in camj['contrast']: need_c['caption_box'] = 4.5  # style caption box: white on a brand colour
    low = {k: camj['contrast'][k] for k, v in need_c.items() if k in camj['contrast'] and camj['contrast'][k] < v}
    res['checks']['contrast'] = camj['contrast']
    if low: fail(f'colours: {", ".join(f"{k.replace(chr(95), chr(32))} {v}:1 (want {need_c[k]})" for k, v in low.items())}: the text is faint on its background. '
                 'Fix: a darker or lighter backdrop in the look (looks/<brand>/look.json), or a backdrop variant (--backdrop flat-dark).')
elif L and L.get('tilt'):
    warn('frame checks skipped: the tilted format moves the whole card; only voice vs action ran')

# ---------- frame sheet for the approval card: the start and end of each step's line, plus each checked moment:
# red = a FAIL line, amber = a warn line (the same verdict as the result lines, so a passed video shows no red frame)
def sheet():
    pts = [(ws[0]['s'] + 0.3, s['scene'], 'start') for s in steps for ws in [said.get(s['scene'])] if ws] \
        + [(ws[-1]['e'] - 0.2, s['scene'], 'end') for s in steps for ws in [said.get(s['scene'])] if ws]
    bad = {}
    for t, sc, kind in marks_bad:  # one tile per moment; a FAIL wins over a warn at the same moment
        k_ = round(t, 1)
        if k_ not in bad or kind == 'FAIL': bad[k_] = (sc, kind)
    pts = sorted(pts + [(t, sc, kind) for t, (sc, kind) in bad.items()])[:24]
    if not pts: return None
    vert = VHEI > VWID; tw = 240 if vert else 400; th = round(tw * VHEI / VWID) // 2 * 2; tiles = []
    for t, sc, kind in pts:
        im = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{max(0, t):.2f}', '-i', vid, '-frames:v', '1', '-vf', f'scale={tw}:{th}', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], capture_output=True).stdout
        if len(im) < tw * th * 3: continue
        im = np.frombuffer(im, np.uint8)[:tw * th * 3].reshape(th, tw, 3).copy()
        edge = {'FAIL': ((40, 40, 230), 5), 'warn': ((0, 170, 255), 4)}.get(kind, ((200, 200, 200), 1))  # BGR: red, amber, gray
        cv2.rectangle(im, (0, 0), (tw - 1, th - 1), *edge)
        cv2.rectangle(im, (0, th - 22), (tw, th), (0, 0, 0), -1)
        cv2.putText(im, f'{t:.1f}s  {step_no.get(sc, "")} {sc} {kind}'[:36], (5, th - 7), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (255, 255, 255), 1, cv2.LINE_AA)
        tiles.append(im)
    cols = 6 if vert else 4; grid = np.full((math.ceil(len(tiles) / cols) * (th + 6), cols * (tw + 6), 3), 255, np.uint8)
    for i, im in enumerate(tiles): r_, c_ = divmod(i, cols); grid[r_ * (th + 6):r_ * (th + 6) + th, c_ * (tw + 6):c_ * (tw + 6) + tw] = im
    out = re.sub(r'\.mp4$', '.frames.jpg', vid); cv2.imwrite(out, grid, [cv2.IMWRITE_JPEG_QUALITY, 82]); return out
res['sheet'] = sheet()
if '--debug' in args: res['acts'] = [{k: v for k, v in a.items() if k not in ('key', 'hold_mover')} for a in acts]
res['pass'] = not res['fails']
json.dump(res, open(re.sub(r'\.mp4$', '.frames.json', vid), 'w'), indent=1)
if '--json' in args: print(json.dumps(res))
else:
    print('PASS' if res['pass'] else 'FAIL', 'frames', os.path.basename(vid), json.dumps({k: v for k, v in res['checks'].items() if k != 'voice_vs_action'}))
    for m_ in res['fails']: print('FAIL', m_)
    for m_ in res['warns']: print('warn', m_)
    if res['sheet']: print('sheet', res['sheet'])
sys.exit(0 if res['pass'] else 1)
