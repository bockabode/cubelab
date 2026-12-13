/* Cubelab — GoCube algorithm trainer */
(function () {
  'use strict';
  const C = window.Cube;
  const $ = s => document.querySelector(s);
  const now = () => performance.now();
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  // ---------------------------------------------------------------- colours
  // GoCube colour index: 0 blue, 1 green, 2 white, 3 yellow, 4 red, 5 orange.
  // Vectors are where each colour sits with white up and green in front.
  const COLORS = [
    { name: 'Blue', hex: '#1565e0', v: [0, 0, -1] },
    { name: 'Green', hex: '#17a35b', v: [0, 0, 1] },
    { name: 'White', hex: '#f3f3ee', v: [0, 1, 0] },
    { name: 'Yellow', hex: '#ffd23f', v: [0, -1, 0] },
    { name: 'Red', hex: '#d8323c', v: [1, 0, 0] },
    { name: 'Orange', hex: '#ff7b1c', v: [-1, 0, 0] },
  ];
  const POS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]]; // U R F D L B
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function orientation(top, front) {
    const t = COLORS[top].v, f = COLORS[front].v;
    if (Math.abs(dot(t, f)) !== 0) return null;
    const r = cross(t, f);
    const colorToHome = COLORS.map(c => {
      const p = [dot(c.v, r), dot(c.v, t), dot(c.v, f)];
      return POS.findIndex(q => q[0] === p[0] && q[1] === p[1] && q[2] === p[2]);
    });
    const homeToColor = [];
    colorToHome.forEach((h, c) => { homeToColor[h] = c; });
    return { colorToHome, homeToColor };
  }

  // ---------------------------------------------------------------- storage
  const KEY = 'cubelab.v1';
  const store = Object.assign({
    stats: {}, custom: [], overrides: {}, selected: {},
    settings: { top: 3, front: 1, mode: 'learn', auf: false, repeat: false, set: 'PLL' },
  }, JSON.parse(localStorage.getItem(KEY) || '{}'));
  store.settings = Object.assign({ top: 3, front: 1, mode: 'learn', auf: false, repeat: false, set: 'PLL', view: 'path', inspection: false, theme: 'auto' }, store.settings);
  store.speed = Object.assign({ times: [] }, store.speed);
  store.versus = Object.assign({ rating: null, games: [], peak: null }, store.versus);
  store.seq = Object.assign({ mode: 'solve', rkind: 'oll', recog: [], pool: { oll: [], pll: [] }, guide: true, show: true, algs: false, weak: false, hist: [] }, store.seq);
  if (store.seq.hist.some(h => !h.steps.some(st => st.key === 'cross'))) store.seq.hist = store.seq.hist.filter(h => h.steps.some(st => st.key === 'cross'));
  const SPEEDY = () => store.settings.view === 'speed' || store.settings.view === 'versus';
  store.pathDone = store.pathDone || {};   // step id -> date finished; never taken away
  const save = () => { store.savedAt = Date.now(); localStorage.setItem(KEY, JSON.stringify(store)); };
  // Ask the browser not to evict our saved data when disk space runs low.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  let ORIENT = orientation(store.settings.top, store.settings.front) || orientation(3, 1);
  const homeHex = h => COLORS[ORIENT.homeToColor[h]].hex;
  // Last-layer practice uses yellow on top, green in front, whatever your saved hold is.
  const LL_TOP = 3, LL_FRONT = 1;
  const savedOrient = () => orientation(store.settings.top, store.settings.front) || orientation(LL_TOP, LL_FRONT);
  const holdIsLL = () => store.settings.top === LL_TOP && store.settings.front === LL_FRONT;
  function llAutoActive() {
    if (store.settings.llAuto === false || holdIsLL()) return false;
    const v = store.settings.view;
    if (v === 'seq') return true;
    if (v !== 'train') return false;
    const cs = curSet().cases;
    return cs.length > 0 && cs.every(c => isLL(findCase(c.id) || c));
  }
  // Re-express the tracked cube in a new hold: a whole-cube rotation, so nothing physical changes.
  function remapState(st, from, to) {
    const N = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const col = (o, c) => N[o.colorToHome[c]];
    const tc = from.homeToColor[0], fc = from.homeToColor[2];        // any two adjacent colours fix the rotation
    const A = [col(from, tc), col(from, fc)], B = [col(to, tc), col(to, fc)];
    A.push(cr(A[0], A[1])); B.push(cr(B[0], B[1]));
    const M = [0, 1, 2].map(i => [0, 1, 2].map(j => A.reduce((acc, a, k) => acc + B[k][i] * a[j], 0)));   // M = B·Aᵀ
    const mul = v => M.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
    const key = (p, n) => p.join() + '|' + n.join();
    const idx = new Map(C.STICKERS.map((x, i) => [key(x.pos, x.n), i]));
    const out = new Array(54);
    C.STICKERS.forEach((x, i) => { out[idx.get(key(mul(x.pos), mul(x.n)))] = to.colorToHome[from.homeToColor[st[i]]]; });
    return out;
  }
  const sameOrient = (a, b) => a.colorToHome.every((h, i) => h === b.colorToHome[i]);
  function syncOrient() {
    const o = llAutoActive() ? orientation(LL_TOP, LL_FRONT) : savedOrient();
    if (sameOrient(o, ORIENT)) return;
    if (T.known && !C.isSolved(T.state)) {
      T.state = remapState(T.state, ORIENT, o);
      T.hist = [];                                                     // guided setups restart from the new frame
    }
    ORIENT = o;
    if (typeof thumbCache !== 'undefined') thumbCache.clear();
  }

  // ---------------------------------------------------------------- algorithm sets
  function baseSets() {
    const s = Object.assign({}, window.ALG_SETS);
    s.Custom = { name: 'My algs', view: 'iso', cases: store.custom };
    return s;
  }
  // Every path step with algorithms is also a practice set, keyed 'PATH-<id>'.
  function sets() {
    const s = baseSets();
    for (const lv of window.PATH) if (lv.kind === 'algs') s['PATH-' + lv.id] = { name: lv.title, path: lv, cases: lv.cases.map(findCase).filter(Boolean) };
    return s;
  }
  const curSet = () => sets()[store.settings.set] || sets().PLL;
  const allCases = () => Object.values(baseSets()).flatMap(s => s.cases.map(c => Object.assign({ setView: s.view }, c)));
  const findCase = id => allCases().find(c => c.id === id);
  const algOf = c => store.overrides[c.id] || c.alg;
  const viewOf = c => c.view || c.setView || 'iso';
  const colorName = i => `<b><span class="swatch" style="background:${COLORS[i].hex}"></span>${COLORS[i].name.toLowerCase()}</b>`;
  const isLL = c => ['pll', 'oll', 'eo'].includes(viewOf(c));

  const thumbCache = new Map();
  function caseState(alg) {
    if (!thumbCache.has(alg)) thumbCache.set(alg, C.applyMoves(C.solved(), C.invert(C.compile(alg).moves)));
    return thumbCache.get(alg);
  }

  // ---------------------------------------------------------------- drawing
  function llSVG(state, mode, cls) {
    const g = 0.06, th = 0.34;
    const out = [];
    const EDGE_IDX = [1, 3, 5, 7, 10, 19, 37, 46];
    const col = i => mode === 'oll' ? (state[i] === 0 ? homeHex(0) : null)
      : mode === 'eo' ? (EDGE_IDX.includes(i) && state[i] === 0 ? homeHex(0) : i === 4 ? homeHex(0) : null)
      : homeHex(state[i]);
    const rect = (x, y, w, h, i) => { const c = col(i); out.push(`<rect class="st${c ? '' : ' off'}" x="${x + g / 2}" y="${y + g / 2}" width="${w - g}" height="${h - g}" rx="0.09"${c ? ` fill="${c}"` : ''}/>`); };
    const o = 0.5;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) rect(o + c, o + r, 1, 1, r * 3 + c);
    for (let k = 0; k < 3; k++) {
      rect(o + k, o + 3 + 0.05, 1, th, 18 + k);            // F
      rect(o + (2 - k), o - 0.05 - th, 1, th, 45 + k);      // B
      rect(o + 3 + 0.05, o + (2 - k), th, 1, 9 + k);        // R
      rect(o - 0.05 - th, o + k, th, 1, 36 + k);            // L
    }
    return `<svg class="${cls || ''}" viewBox="0 0 4 4" xmlns="http://www.w3.org/2000/svg">${out.join('')}</svg>`;
  }
  const ISO = { n: [[0, 1, 0], [1, 0, 0], [0, 0, 1]], r: [[1, 0, 0], [0, 0, -1], [1, 0, 0]], d: [[0, 0, 1], [0, -1, 0], [0, -1, 0]] };
  function isoSVG(state, cls) {
    const c30 = Math.cos(Math.PI / 6);
    const P = v => [((v[0] - v[2]) * c30).toFixed(3), (-v[1] + (v[0] + v[2]) * 0.5).toFixed(3)];
    const out = [];
    for (let f = 0; f < 3; f++) for (let row = 0; row < 3; row++) for (let colm = 0; colm < 3; colm++) {
      const n = ISO.n[f], r = ISO.r[f], d = ISO.d[f];
      const ctr = [0, 1, 2].map(k => n[k] * 1.5 + r[k] * (colm - 1) + d[k] * (row - 1));
      const h = 0.45;
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => P([0, 1, 2].map(k => ctr[k] + r[k] * a * h + d[k] * b * h)).join(','));
      out.push(`<polygon points="${pts.join(' ')}" class="sti" fill="${homeHex(state[f * 9 + row * 3 + colm])}"/>`);
    }
    return `<svg class="${cls || ''}" viewBox="-2.75 -3.15 5.5 6.3" xmlns="http://www.w3.org/2000/svg">${out.join('')}</svg>`;
  }
  const caseSVG = (c, state, cls) => isLL(c) ? llSVG(state, viewOf(c), cls) : isoSVG(state, cls);

  // ---------------------------------------------------------------- cube tracker
  const SOLVED = C.solved();
  const AUF_STATES = [1, 2, 3].map(n => C.applyMoves(SOLVED, [{ f: 0, n }]));
  const T = { state: SOLVED, known: true, hist: [], serial: 0, log: [] };

  function resetSolved(reason, fromCube) {
    T.state = SOLVED; T.known = true; T.hist = [];
    if (store.settings.view === 'seq' && store.seq.mode === 'recog') {
      if (RQ && RQ.phase === 'scramble') genRecog();
    } else if (store.settings.view === 'seq') {
      if (SQ && SQ.phase === 'solve' && fromCube) seqFinishAll();
      else if (SQ && SQ.phase !== 'scramble') { SQ.phase = 'scramble'; stopTimer(); }
    } else if (SPEEDY()) {
      if (SP && SP.phase === 'solve' && fromCube) finishSpeed(true);
      else if (VS && VS.phase === 'race' && SP && SP.phase === 'solve') { vsGiveUp(); return; }
      else if (SP && SP.phase !== 'scramble') { SP.phase = 'scramble'; stopTimer(); }
    } else if (D && D.phase === 'solve' && fromCube) finishSolve(true);
    else if (D && (D.phase === 'ready' || D.phase === 'solve')) { D.phase = 'setup'; stopTimer(); }
    if (reason) toast(reason);
    render();
  }

  function onMove(m, src) {
    T.serial++;
    T.log.unshift({ m, src, t: Date.now() });
    T.log.length = Math.min(T.log.length, 24);
    if (T.known) {
      T.state = C.applyMoves(T.state, [m]);
      if (C.isSolved(T.state)) T.hist = [];
      else {
        const k = AUF_STATES.findIndex(s => C.sameState(s, T.state));
        T.hist = k >= 0 ? [{ f: 0, n: k + 1 }] : C.simplify(T.hist.concat([m]));
      }
      if (store.settings.view === 'seq') { if (store.seq.mode === 'recog') recogMove(m); else seqMove(m); } else if (SPEEDY()) speedMove(m); else drillMove(m);
    }
    if (GC.connected) scheduleStateCheck();
    render();
  }

  // ---------------------------------------------------------------- drill logic
  let D = null;
  let lastResult = null;
  const session = [];

  function buildDrill(c) {
    const auf = store.settings.auf ? Math.floor(Math.random() * 4) : 0;
    const full = (auf ? ['', 'U', 'U2', "U'"][auf] + ' ' : '') + algOf(c);
    const comp = C.compile(full);
    const G = [], groupOrient = [[0, 1, 2, 3, 4, 5]], tokens = [];
    let mi = 0;
    comp.tokens.forEach((t, i) => {
      for (const m of comp.rawMoves.slice(mi, t.moveEnd)) {
        if (!m.n) continue;
        const last = G[G.length - 1];
        if (last && C.AXIS_OF[last[0].f] === C.AXIS_OF[m.f]) last.push(m); else G.push([m]);
      }
      mi = t.moveEnd;
      tokens.push({ text: t.text, groupEnd: G.length, rot: /^[xyz]/.test(t.text), auf: auf && i === 0 });
      groupOrient[G.length] = t.orient;
    });
    const groups = G.map(g => C.simplify(g)).filter(g => g.length);
    for (let k = 1; k <= groups.length; k++) if (!groupOrient[k]) groupOrient[k] = groupOrient[k - 1];
    const expected = groups.flat();
    const setup = C.invert(expected);
    const cs = C.applyMoves(SOLVED, setup);
    const cp = [cs];
    groups.forEach((g, k) => cp.push(C.applyMoves(cp[k], g)));
    return {
      c, auf, tokens, groups, groupOrient, expected, setup, caseState: cs, cp,
      qtmTarget: expected.reduce((a, m) => a + (m.n === 2 ? 2 : 1), 0),
      phase: 'setup', solveHist: [], qt: 0, dirty: false, revealed: store.settings.mode === 'learn', progress: { done: 0 },
    };
  }

  function selectedIds() {
    const s = curSet();
    const sel = store.selected[store.settings.set];
    const ids = s.cases.map(c => c.id);
    return sel ? ids.filter(id => sel.includes(id)) : ids;
  }
  function pickNext() {
    const ids = selectedIds();
    if (!ids.length) return null;
    if (store.settings.repeat && D && ids.includes(D.c.id)) return findCase(D.c.id);
    const pool = ids.length > 1 && D ? ids.filter(id => id !== D.c.id) : ids;
    const avgs = pool.map(id => avgOf(id)).filter(Boolean);
    const mean = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : 1;
    const w = pool.map(id => {
      const st = store.stats[id];
      if (!st || !st.n) return 3;
      const a = avgOf(id) || mean;
      const recentDirty = st.recent.slice(-5).filter(r => !r).length;
      return 1 + Math.min(3, Math.max(0.4, a / mean)) + recentDirty * 0.6;
    });
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return findCase(pool[i]); }
    return findCase(pool[pool.length - 1]);
  }
  let drillSeq = 0;
  function nextDrill(c) {
    const cc = c || pickNext();
    D = cc ? buildDrill(cc) : null;
    if (D) D.uid = ++drillSeq;
    if (D && T.known && C.sameState(T.state, D.caseState)) D.phase = 'ready';
    render();
  }

  function drillMove(m) {
    if (!D) return;
    if (D.phase === 'setup') {
      if (C.sameState(T.state, D.caseState)) D.phase = 'ready';
      return;
    }
    if (D.phase === 'ready') {
      D.phase = 'solve'; D.t0 = now(); D.solveHist = []; D.qt = 0;
      startTimer();
    }
    if (D.phase === 'solve') {
      D.qt++; D.tLast = now();
      D.solveHist = C.simplify(D.solveHist.concat([m]));
      if (C.isSolved(T.state) || (AUF_STATES.some(s => C.sameState(s, T.state)))) return finishSolve(false);
      D.progress = progress();
      if (D.progress.off && store.settings.mode === 'learn') D.dirty = true;
    }
  }

  function progress() {
    for (let k = D.groups.length; k >= 0; k--) if (C.sameState(T.state, D.cp[k])) return { done: k };
    return matchGroups(C.simplify(C.invert(D.solveHist).concat(D.expected)), D.groups);
  }

  // Compare the remaining path (plan) with the target move groups G.
  // Returns how many groups are done, a half-finished group, or the moves needed to get back on track.
  function matchGroups(plan, G) {
    const PG = C.groups(plan), PK = PG.map(C.groupKey), GK = G.map(C.groupKey);
    for (let j = 0; j <= GK.length; j++) {
      const suf = GK.slice(j);
      if (suf.length > PK.length) continue;
      const tail = PK.slice(PK.length - suf.length);
      if (!tail.every((x, i) => x === suf[i])) continue;
      const dev = PG.slice(0, PK.length - suf.length);
      if (!dev.length) return { done: j };
      const prev = G[j - 1];
      if (dev.length === 1 && prev && C.AXIS_OF[dev[0][0].f] === C.AXIS_OF[prev[0].f] && dev[0].every(m => prev.some(e => e.f === m.f)))
        return { done: j - 1, partial: dev[0] };
      return { done: j, off: dev.flat() };
    }
    return { done: 0, off: plan };
  }

  // ---------------------------------------------------------------- speed solve
  let SP = null;
  let lastSpeed = null;
  const EDGES = C.CUBIES.filter(c => c.stickers.length === 2);
  const CORNERS = C.CUBIES.filter(c => c.stickers.length === 3);
  const faceOf = i => Math.floor(i / 9);
  const pieceSolved = (st, cb) => cb.stickers.every(i => st[i] === faceOf(i));
  const crossDone = (st, f) => EDGES.filter(e => e.stickers.some(i => faceOf(i) === f)).every(e => pieceSolved(st, e));
  const f2lDone = (st, f) => EDGES.concat(CORNERS).filter(cb => !cb.stickers.some(i => faceOf(i) === C.OPP[f])).every(cb => pieceSolved(st, cb));
  const ollDone = (st, f) => f2lDone(st, f) && [0, 1, 2, 3, 4, 5, 6, 7, 8].every(k => st[C.OPP[f] * 9 + k] === C.OPP[f]);
  const FACE_IDS = [0, 1, 2, 3, 4, 5];

  // Random-move scramble: no face twice in a row, no three turns on one axis.
  function genScramble(len) {
    const out = [];
    while (out.length < len) {
      const f = Math.floor(Math.random() * 6);
      const a = out[out.length - 1], b = out[out.length - 2];
      if (a && a.f === f) continue;
      if (a && b && C.AXIS_OF[a.f] === C.AXIS_OF[f] && C.AXIS_OF[b.f] === C.AXIS_OF[f]) continue;
      out.push({ f, n: 1 + Math.floor(Math.random() * 3) });
    }
    return C.simplify(out);
  }

  // ---------------------------------------------------------------- solve-time prediction
  // Scramble difficulty: the optimal cross length on each face (exact, from a lookup table)
  // and how many F2L pairs are already made. Your history: recency-weighted step times from up
  // to 100 solves, plus how much harder crosses and free pairs actually changed YOUR times.
  const EDGE_ST = [];                                   // the 24 edge stickers
  C.CUBIES.filter(c => c.stickers.length === 2).forEach(c => EDGE_ST.push(...c.stickers));
  const SLOT = new Int8Array(54).fill(-1); EDGE_ST.forEach((st, k) => { SLOT[st] = k; });
  const PARTNER = new Int8Array(54).fill(-1);
  C.CUBIES.filter(c => c.stickers.length === 2).forEach(c => { PARTNER[c.stickers[0]] = c.stickers[1]; PARTNER[c.stickers[1]] = c.stickers[0]; });
  // MOVE[f*3+a][slot] = where an edge sticker in that slot goes after turning face f (a+1) quarter turns
  const MOVE = [];
  for (let f = 0; f < 6; f++) for (let a = 1; a <= 3; a++) {
    const m = new Int8Array(24);
    EDGE_ST.forEach((st, k) => { let x = st; for (let r = 0; r < a; r++) x = C.FACE_PERM[f][x]; m[k] = SLOT[x]; });
    MOVE.push(m);
  }
  const crossTables = {};
  const crossEdges = f => EDGE_ST.filter(st => faceOf(st) === f).sort((a, b) => faceOf(PARTNER[a]) - faceOf(PARTNER[b]));
  function crossTable(f) {                              // BFS over the 190,080 cross states (~30 ms)
    if (crossTables[f]) return crossTables[f];
    const D = new Uint8Array(331776).fill(255), Q = new Int32Array(190080);
    const home = crossEdges(f).map(st => SLOT[st]);
    const enc = (a, b, c, d) => ((a * 24 + b) * 24 + c) * 24 + d;
    let head = 0, tail = 0;
    D[Q[tail++] = enc(...home)] = 0;
    while (head < tail) {
      const x = Q[head++], d = D[x];
      const a = (x / 13824) | 0, b = ((x / 576) | 0) % 24, c = ((x / 24) | 0) % 24, e = x % 24;
      for (const m of MOVE) {
        const y = enc(m[a], m[b], m[c], m[e]);
        if (D[y] === 255) { D[y] = d + 1; Q[tail++] = y; }
      }
    }
    return (crossTables[f] = D);
  }
  function crossLen(state, f) {
    const pos = crossEdges(f).map(st => faceOf(PARTNER[st]));   // partner colours, in table order
    const slots = pos.map(col => { for (const st of EDGE_ST) if (state[st] === f && state[PARTNER[st]] === col) return SLOT[st]; return 0; });
    return crossTable(f)[((slots[0] * 24 + slots[1]) * 24 + slots[2]) * 24 + slots[3]];
  }
  // F2L pairs already connected (corner + edge next to each other with matching colours), and solved slots
  const adjacent = (i, j) => faceOf(i) === faceOf(j) && Math.abs((i % 9 % 3) - (j % 9 % 3)) + Math.abs(((i % 9) / 3 | 0) - ((j % 9) / 3 | 0)) === 1;
  function pairInfo(state, f) {
    let free = 0, solved = 0;
    for (const cn of CORNERS.filter(c => c.stickers.some(i => faceOf(i) === f))) {
      const cols = cn.stickers.map(faceOf).filter(c => c !== f);                 // the two side colours
      const ed = EDGES.find(e => { const ec = e.stickers.map(faceOf); return cols.every(c => ec.includes(c)); });
      if (pieceSolvedAt(state, cn) && pieceSolvedAt(state, ed)) { solved++; continue; }
      const where = (cubieCols, col) => { for (const c of (cubieCols.length === 3 ? CORNERS : EDGES)) for (const st of c.stickers) if (state[st] === col && c.stickers.map(x => state[x]).sort().join() === cubieCols.slice().sort().join()) return st; return -1; };
      const cc = [f, ...cols], ec = cols;
      if (cols.every(col => adjacent(where(cc, col), where(ec, col)))) free++;
    }
    return { free, solved };
  }
  const pieceSolvedAt = (st, cb) => cb.stickers.every(i => st[i] === faceOf(i));

  const scrCache = new Map();
  function scrFeatures(state, faces) {
    const out = {};
    for (const f of faces) out[f] = { cross: crossLen(state, f), ...pairInfo(state, f) };
    return out;
  }
  function pastFeatures(r, f) {
    const key = r.scr + '|' + f;
    if (!scrCache.has(key)) {
      const st = C.applyMoves(SOLVED, C.compile(r.scr).moves);
      scrCache.set(key, scrFeatures(st, [f])[f]);
    }
    return scrCache.get(key);
  }
  const whiteHome = () => ORIENT.colorToHome[2];
  // Weighted least-squares slope, pulled toward a sensible prior when data is thin
  function slope(xs, ys, ws, prior, n0) {
    let sw = 0, mx = 0, my = 0;
    xs.forEach((x, k) => { sw += ws[k]; mx += ws[k] * x; my += ws[k] * ys[k]; });
    mx /= sw; my /= sw;
    let sxx = 0, sxy = 0;
    xs.forEach((x, k) => { sxx += ws[k] * (x - mx) ** 2; sxy += ws[k] * (x - mx) * (ys[k] - my); });
    const neff = sw * sw / ws.reduce((a, w) => a + w * w, 0);
    const bh = sxx > 1e-6 ? sxy / sxx : prior;
    const conf = sxx / sw > 0.25 ? neff : 0;            // no spread in x → nothing to learn from
    return { b: (conf * bh + n0 * prior) / (conf + n0), mx, my };
  }

  function predictFor(state) {
    const all = store.speed.times.filter(r => r.p !== 'DNF' && r.sp && r.t > 0).slice(-100);
    if (all.length < 3) return { need: 3 - all.length };
    const n = all.length, ws = all.map((_, k) => Math.pow(0.97, n - 1 - k));   // recent solves count most
    const segs = all.map(r => splitParts(r.sp, r.t).map(p => p.seg));
    // Clip outliers per step (a fumbled F2L shouldn't move the forecast much)
    const robustMean = k => {
      const v = segs.map(x => x[k]), med = [...v].sort((a, b) => a - b)[v.length >> 1];
      const mad = [...v.map(x => Math.abs(x - med))].sort((a, b) => a - b)[v.length >> 1] || med * 0.15;
      let sw = 0, sm = 0;
      v.forEach((x, i) => { const c = Math.max(med - 2.5 * mad, Math.min(med + 2.5 * mad, x)); sw += ws[i]; sm += ws[i] * c; });
      return sm / sw;
    };
    const base = [0, 1, 2, 3].map(robustMean);
    // Which cross colour(s) you use
    const cfCount = {};
    all.forEach(r => { if (r.cf != null) cfCount[r.cf] = (cfCount[r.cf] || 0) + 1; });
    const counted = Object.values(cfCount).reduce((a, b) => a + b, 0);
    let faces = Object.keys(cfCount).map(Number).filter(f => cfCount[f] / counted >= 0.15);
    if (!faces.length) faces = [whiteHome()];
    // This scramble on your face(s): you'd pick the easiest cross
    const now = scrFeatures(state, faces);
    const fBest = faces.reduce((a, b) => now[b].cross < now[a].cross ? b : a);
    const cur = now[fBest];
    // Past scrambles on the face you actually used
    const feats = all.map(r => pastFeatures(r, r.cf != null ? r.cf : fBest));
    const pairsScore = x => x.free + 1.5 * x.solved;
    const crossFit = slope(feats.map(x => x.cross), segs.map(x => x[0]), ws, base[0] / Math.max(4, feats.reduce((a, x) => a + x.cross, 0) / n) * 0.75, 12);
    const f2lFit = slope(feats.map(pairsScore), segs.map(x => x[1]), ws, -(base[1] / 4) * 0.4, 12);
    const cb = Math.max(0, Math.min(crossFit.b, base[0])), fb = Math.max(-base[1] / 4, Math.min(0, f2lFit.b));
    const parts = [
      Math.max(base[0] * 0.35, base[0] + cb * (cur.cross - crossFit.mx)),
      Math.max(base[1] * 0.5, base[1] + fb * (pairsScore(cur) - f2lFit.mx)),
      base[2], base[3],
    ];
    const total = parts.reduce((a, b) => a + b, 0);
    // Spread: how far your real times landed from what this model would have said
    const fitted = feats.map((x, k) => Math.max(0, base[0] + cb * (x.cross - crossFit.mx)) + Math.max(0, base[1] + fb * (pairsScore(x) - f2lFit.mx)) + base[2] + base[3]);
    // (residuals are capped so one fumbled or freak solve can't blow up the range)
    const res = all.map((r, k) => r.t - fitted[k]);
    const medAbs = [...res.map(Math.abs)].sort((a, b) => a - b)[res.length >> 1] || 1000;
    const cap = 3 * 1.4826 * medAbs;
    let sw = 0, sv = 0;
    res.forEach((x, k) => { const c = Math.max(-cap, Math.min(cap, x)); sw += ws[k]; sv += ws[k] * c * c; });
    const sd = Math.sqrt(sv / sw);
    const baseTotal = base.reduce((a, b) => a + b, 0);
    // How you solve the last layer, read from your recorded turns
    const withMv = all.filter(r => r.mv && r.mv.length).slice(-20);
    const llTurns = k => { if (!withMv.length) return null; const v = withMv.map(r => { const ps = splitParts(r.sp, r.t); const lo = k ? ps[k - 1].cum : 0, hi = ps[k].cum; return r.mv.filter(m => m[0] > lo && m[0] <= hi).length; }); return v.reduce((a, b) => a + b, 0) / v.length; };
    const ollT = llTurns(2), pllT = llTurns(3);
    const preds = store.speed.times.filter(r => r.pred && r.p !== 'DNF').slice(-12);
    const mae = preds.length >= 3 ? preds.reduce((a, r) => a + Math.abs(r.t - r.pred), 0) / preds.length : null;
    return {
      total, parts, sd, n, baseTotal, face: fBest, cur, usualCross: crossFit.mx, usualPairs: f2lFit.mx, mae,
      ollLook: ollT == null ? '' : ollT > 15 ? '2-look' : '1-look', pllLook: pllT == null ? '' : pllT > 19 ? '2-look' : '1-look',
      rel: (total - baseTotal) / baseTotal,
    };
  }

  let predOpen = false;
  function predChip() {
    const P = SP && SP.pred;
    if (!P) return '';
    if (P.need) return `<span class="pred-chip pending" title="Predictions start after 3 speed solves">Prediction in ${P.need} solve${P.need === 1 ? '' : 's'}</span>`;
    const tag = P.rel < -0.03 ? ['easy', 'Easier than usual'] : P.rel > 0.03 ? ['hard', 'Harder than usual'] : ['avg', 'Typical'];
    return `<button class="pred-chip" data-pred data-key="p" aria-expanded="${predOpen}" aria-controls="predDetail" title="Predicted time for this scramble">
      <span class="pred-lbl">Predicted</span> <b>${fmtMs(P.total)}</b> <span class="pred-sd">±${(P.sd / 1000).toFixed(1)}</span> <span class="pred-tag ${tag[0]}">${tag[1]}</span></button>`;
  }
  function predDetail() {
    const P = SP && SP.pred;
    if (!P || P.need || !predOpen) return '';
    const col = COLORS[ORIENT.homeToColor[P.face]].name.toLowerCase();
    const why = [
      `Best cross: <b>${P.cur.cross} moves</b> on ${col} <span class="muted">(your scrambles average ${P.usualCross.toFixed(1)})</span>`,
      P.cur.free || P.cur.solved ? `<b>${P.cur.free ? `${P.cur.free} pair${P.cur.free > 1 ? 's' : ''} already made` : ''}${P.cur.free && P.cur.solved ? ', ' : ''}${P.cur.solved ? `${P.cur.solved} slot${P.cur.solved > 1 ? 's' : ''} already solved` : ''}</b>` : 'No free pairs',
      `Your recent OLL${P.ollLook ? ` <span class="muted">(${P.ollLook})</span>` : ''}`,
      `Your recent PLL${P.pllLook ? ` <span class="muted">(${P.pllLook})</span>` : ''}`,
    ];
    return `<div class="pred-detail" id="predDetail">
      <table class="steps"><tbody>${P.parts.map((ms, k) => `<tr><td><span class="sdot" style="background:var(${STEP_VAR[k]})"></span>${SPLIT_NAMES[k]}</td><td class="n">${fmtMs(ms)}</td><td>${why[k]}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">Range ${fmtMs(Math.max(0, P.total - P.sd))} to ${fmtMs(P.total + P.sd)} (about 2 in 3 solves land here). Based on your last ${P.n} solves, newest counting most, and what crosses and free pairs have cost you before.${P.mae != null ? ` Recent predictions were off by ${fmtMs(P.mae)} on average.` : ''} Penalties aren't included.</p>
    </div>`;
  }

  function makeScramble() {
    const moves = genScramble(20);
    SP = { moves, groups: C.groups(moves), target: C.applyMoves(SOLVED, moves), phase: 'scramble', splits: {}, qt: 0 };
    try { SP.pred = predictFor(SP.target); } catch (e) { console.warn('[Cubelab] prediction failed', e); SP.pred = null; }
    stopTimer();
    if (T.known && C.sameState(T.state, SP.target)) enterInspect();
  }
  function newScramble() { makeScramble(); render(); }
  function enterInspect() {
    SP.phase = 'inspect'; SP.inspectStart = now();
    startTimer();
  }
  function speedMove(m) {
    if (!SP) return;
    if (SP.phase === 'scramble') {
      if (C.sameState(T.state, SP.target)) enterInspect();
      return;
    }
    if (SP.phase === 'inspect') {
      SP.phase = 'solve'; SP.t0 = now(); SP.qt = 0; SP.splits = {}; SP.log = [];
      SP.insp = Math.round(SP.t0 - SP.inspectStart);
      const insp = SP.insp / 1000;
      SP.penalty = !store.settings.inspection ? 0 : insp > 17 ? 'DNF' : insp > 15 ? 2 : 0;
    }
    if (SP.phase !== 'solve') return;
    SP.qt++; SP.tLast = now();
    const t = SP.tLast - SP.t0, st = T.state, sp = SP.splits;
    SP.log.push([Math.round(t), m.f, m.n]);
    if (sp.f2l == null) {
      const f = FACE_IDS.find(x => f2lDone(st, x));
      if (f != null) { SP.crossFace = f; if (sp.cross == null) sp.cross = t; sp.f2l = t; }
      else if (sp.cross == null && FACE_IDS.some(x => crossDone(st, x))) sp.cross = t;
    }
    if (sp.f2l != null && sp.oll == null && ollDone(st, SP.crossFace)) sp.oll = t;
    if (C.isSolved(st)) finishSpeed(false);
  }
  function finishSpeed(viaSync) {
    const t = Math.round((SP.tLast || now()) - SP.t0);
    const sp = { cross: SP.splits.cross, f2l: SP.splits.f2l, oll: SP.splits.oll };
    for (const k in sp) sp[k] = Math.round(sp[k] == null ? t : sp[k]);
    const rec = { t, p: SP.penalty || 0, scr: C.fmt(SP.moves), sp, qt: SP.qt, d: Date.now(), sync: viaSync || undefined,
      mv: SP.log || [], insp: SP.insp, cf: SP.crossFace, ins: !!store.settings.inspection,
      pred: SP.pred && SP.pred.total ? Math.round(SP.pred.total) : undefined };
    store.speed.times.push(rec);
    if (store.speed.times.length > 2000) store.speed.times.shift();
    // Turn-by-turn timing is kept for the latest 300 solves so storage stays small.
    const tl = store.speed.times; for (let k = 0; k < tl.length - 300; k++) if (tl[k].mv) delete tl[k].mv;
    save();
    lastSpeed = rec;
    const beat = rec.pred && valOf(rec) < rec.pred;
    if (beat) confetti($('#spStage'));
    if (store.settings.view === 'versus' && VS && VS.phase === 'race') { rec.vs = VS.bot.name; save(); checkPathProgress(); vsFinish(rec); return; }
    announce(`Solved in ${fmtRec(rec)} seconds, ${rec.qt} turns.${beat ? ` You beat the predicted ${fmtMs(rec.pred)}!` : ''} New scramble ready.`);
    checkPathProgress();
    newScramble();
  }
  function speedTick() {
    const el = $('#spTimer');
    if (!el || !SP) return;
    if (SP.phase === 'solve') { el.textContent = fmtMs(now() - SP.t0); paceTick(); }
    else if (SP.phase === 'inspect' && store.settings.inspection) {
      const left = 15 - (now() - SP.inspectStart) / 1000;
      el.textContent = left > 0 ? Math.ceil(left) : left > -2 ? '+2' : 'DNF';
    }
  }


  // ---- Confetti: a short burst in the cube's sticker colours, from the given element
  function confetti(from) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { toast('You beat the predicted time!'); return; }
    const cv = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    const W = innerWidth, H = innerHeight;
    cv.className = 'confetti'; cv.width = W * dpr; cv.height = H * dpr; cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const r = from ? from.getBoundingClientRect() : { left: W / 2 - 100, width: 200, top: H / 3, height: 0 };
    const ox = r.left + r.width / 2, oy = Math.max(40, r.top + Math.min(r.height, 160) * 0.5);
    const cols = COLORS.map(c => c.hex);
    const P = Array.from({ length: 160 }, (_, i) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1, sp = 7 + Math.random() * 10;
      return { x: ox + (Math.random() - 0.5) * 60, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4, tilt: Math.random() * 6.28, vt: 0.08 + Math.random() * 0.12, c: cols[i % cols.length] };
    });
    const dur = 2200, t0 = performance.now();
    let last = t0;
    (function frame(t) {
      const dt = Math.min(2.5, (t - last) / 16.67), age = t - t0; last = t;
      ctx.clearRect(0, 0, W, H);
      const fade = age > dur - 600 ? Math.max(0, (dur - age) / 600) : 1;
      for (const p of P) {
        p.vx *= Math.pow(0.985, dt); p.vy = p.vy * Math.pow(0.985, dt) + 0.32 * dt;     // drag and gravity
        p.x += p.vx * dt + Math.sin(p.tilt) * 0.6; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.tilt += p.vt * dt;
        if (p.y > H + 20) continue;
        ctx.save(); ctx.globalAlpha = fade; ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.tilt));                                                  // flutter
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        if (p.c === '#f3f3ee') { ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1; ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h); }
        ctx.restore();
      }
      if (age < dur) requestAnimationFrame(frame); else cv.remove();
    })(t0);
  }
  const valOf = r => r.p === 'DNF' ? Infinity : r.t + (r.p === 2 ? 2000 : 0);
  function avgN(list, n) {
    if (list.length < n) return null;
    const v = list.slice(-n).map(valOf).sort((a, b) => a - b);
    const trim = Math.max(1, Math.ceil(n * 0.05));
    const mid = v.slice(trim, n - trim);
    return mid.includes(Infinity) ? Infinity : mid.reduce((a, b) => a + b, 0) / mid.length;
  }
  function fmtMs(ms) {
    if (ms == null) return '—';
    if (ms === Infinity) return 'DNF';
    const s = ms / 1000;
    return s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}` : s.toFixed(2);
  }
  const fmtRec = r => r.p === 'DNF' ? `DNF(${fmtMs(r.t)})` : fmtMs(valOf(r)) + (r.p === 2 ? '+' : '');

  function finishSolve(viaSync) {
    const t = D.qt ? (D.tLast - D.t0) / 1000 : 0;
    const clean = !D.dirty && (store.settings.mode === 'learn' || !D.revealed);
    const st = store.stats[D.c.id] || (store.stats[D.c.id] = { n: 0, times: [], recent: [], best: null });
    st.n++; st.times.push(+t.toFixed(3)); st.times = st.times.slice(-12);
    st.recent.push(clean); st.recent = st.recent.slice(-10);
    if (clean && (st.best == null || t < st.best)) st.best = +t.toFixed(3);
    if (store.settings.mode === 'recall') {
      st.streak = clean ? (st.streak || 0) + 1 : 0;
      if (st.streak >= MASTER_STREAK && !st.mastered) { st.mastered = true; toast(`${D.c.name} mastered`); }
    }
    save();
    checkPathProgress();
    lastResult = { c: D.c, t, qt: D.qt, target: D.qtmTarget, clean, viaSync, mode: store.settings.mode };
    announce(`${D.c.name} solved in ${t.toFixed(2)} seconds, ${D.qt} turns${clean ? ', clean' : ''}. Next case loaded.`);
    session.unshift(lastResult); session.length = Math.min(session.length, 30);
    stopTimer();
    nextDrill();
  }

  function avgOf(id) {
    const st = store.stats[id];
    if (!st || !st.times.length) return null;
    const ts = st.times.slice(-5);
    return ts.reduce((a, b) => a + b, 0) / ts.length;
  }

  // ---------------------------------------------------------------- timer
  let raf = 0;
  function startTimer() {
    cancelAnimationFrame(raf);
    const tick = () => {
      if (store.settings.view === 'seq') { if (store.seq.mode === 'recog') recogTick(); else seqTick(); }
      else if (SPEEDY()) { speedTick(); if (VS) vsTick(); }
      else {
        const el = $('#timer');
        if (el && D && D.phase === 'solve') el.textContent = ((now() - D.t0) / 1000).toFixed(2);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  const stopTimer = () => cancelAnimationFrame(raf);

  // ---------------------------------------------------------------- GoCube Bluetooth
  const SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const CH_WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const CH_NOTIFY = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
  const GC = { connected: false, connecting: false, reconnecting: false, waiting: false, manual: false, device: null, tx: null, battery: null, name: '',
    buf: [], checkTimer: 0, reqSerial: -1, first: true, retry: 0, retryTimer: 0, watch: null, lowWarned: false };
  const CUBE_NAME = /^(GoCube|Rubik|GAN|MG|AiCube)/i;
  const isGan = d => GanCube.NAME_RE.test((d && d.name) || '');
  const shortName = n => (String(n || '').split(/[_-]/)[0] || 'Cube');                // GoCube_XXXXXX_1 → GoCube, GANicXX-1 → GANicXX
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('Timed out'), { name: 'NetworkError' })), ms))]);

  // First time: the browser's picker. After that the cube is remembered and reconnects by itself.
  async function connect() {
    if (!navigator.bluetooth) { showBtHelp(); return; }
    GC.manual = false;
    if (GC.device && !GC.connected) {                                                // known cube: try it before showing the picker
      if (await tryConnect(true)) return;
    }
    try {
      GC.connecting = true; render();
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'GoCube' }, { namePrefix: 'Rubik' }, { namePrefix: 'GAN' }, { namePrefix: 'MG' }, { namePrefix: 'AiCube' }],
        optionalServices: [SVC, GanCube.SERVICE, ...GanCube.NEWER_SERVICES],   // gen 2, gen 3, gen 4
        optionalManufacturerData: GanCube.CIC_LIST,                 // GAN cubes put their address here
      });
      attach(device);
      GC.quiet = false;
      await openGatt();
    } catch (e) {
      GC.connecting = false;
      const msg = btError(e);
      if (msg) toast(msg, 6000);
      render();
    }
  }
  function attach(device) {
    if (GC.device === device) return;
    stopWatching();
    GC.device = device;
    device.addEventListener('gattserverdisconnected', onDisconnect);
    device.addEventListener('advertisementreceived', ev => {
      const mac = isGan(device) && GanCube.macFromAdvert(ev);
      if (mac) { cubeMacs()[device.id] = mac; save(); if (GC.macWait) GC.macWait(mac); }
      if (!GC.connected && !GC.connecting && !GC.manual && !GC.macWait) tryConnect(true);
    });
    store.settings.cubeId = device.id; save();
  }
  // Turn Web Bluetooth errors into something actionable. Closing the picker stays silent.
  function btError(e) {
    const m = String((e && e.message) || e || '');
    console.warn('[Cubelab] Bluetooth:', e && e.name, m);
    if (e && e.name === 'NotFoundError' && /cancel/i.test(m)) return '';
    if (/unsupported GAN protocol Gen4/.test(m)) return `${(GC.ganUnsupported || {}).name || 'This GAN cube'} uses GAN's Gen4 protocol, which is switched off in Cubelab for now.`;
    if (/unsupported GAN protocol/.test(m)) { const u = GC.ganUnsupported || {}; return `${u.name || 'This GAN cube'} uses GAN's newer ${u.gen && u.gen !== 'unknown' ? u.gen + ' ' : ''}protocol, which Cubelab doesn't support yet. Tell Claude this message and it can add it.`; }
    if (/adapter not available|bluetooth.*(off|unavailable)/i.test(m)) return 'Bluetooth is off or unavailable on this computer. Turn it on and try again.';
    if (e && e.name === 'NotFoundError') return 'No cube found. Give the cube a turn to wake it, close its phone app, and try again.';
    if (e && e.name === 'SecurityError') return 'The browser blocked Bluetooth for this page. Open it at http://localhost:8765 in Chrome, Edge or Vivaldi.';
    if (/GATT|disconnected|NetworkError|Timed out/i.test(m) || (e && e.name === 'NetworkError')) return 'The cube dropped the connection. Turn it, make sure no phone is connected to it, then press Connect again.';
    return 'Could not connect: ' + m;
  }
  // Open the connection, retrying once: the first GATT connect to a cube that just woke often fails.
  async function openGatt() {
    let err;
    for (let attempt = 0; attempt < 2; attempt++) {
      try { await gattSetup(); err = null; break; }
      catch (e) { err = e; if (/^cancel/.test(e.message || '')) break; try { GC.device.gatt.disconnect(); } catch (_) { /* already closed */ } await new Promise(r => setTimeout(r, 400)); }
    }
    if (err) throw err;
    const again = GC.name && GC.retry === 0 && !GC.reconnecting;
    GC.connected = true; GC.connecting = false; GC.reconnecting = false; GC.waiting = false; GC.retry = 0;
    GC.name = shortName(GC.device.name); GC.first = true; GC.manual = false;
    stopWatching(); clearTimeout(GC.retryTimer);
    toast((again ? 'Reconnected to ' : 'Connected to ') + GC.name);
    requestState();
    setTimeout(() => GC.drv.battery(), 400);
    clearInterval(GC.battTimer);
    GC.battTimer = setInterval(() => GC.connected && GC.drv.battery(), 60000);
    render();
  }
  async function gattSetup() {
    GC.drv = isGan(GC.device) ? await ganDriver() : goCubeDriver;
    await withTimeout((async () => { const server = await GC.device.gatt.connect(); await GC.drv.setup(server); })(), 9000);
  }
  // ---- GoCube: plain frames, one-byte requests
  const goCubeDriver = {
    kind: 'gocube',
    async setup(server) {
      const svc = await server.getPrimaryService(SVC);
      const rx = await svc.getCharacteristic(CH_NOTIFY);
      GC.tx = await svc.getCharacteristic(CH_WRITE);
      listen(rx, bytes => onBytes(bytes));
      await rx.startNotifications();
    },
    state() { write([0x33]); },
    battery() { write([0x32]); },
  };
  // ---- GAN (2nd generation): AES-encrypted 20-byte messages, key salted by the cube's address
  async function ganDriver() {
    const mac = await ganAddress(GC.device);
    const codec = GanCube.makeCodec(mac, GC.device.name);
    let st = { lastSerial: -1, buf: [] }, gen = 2, verified = false;
    const send = bytes => write(codec.encrypt(bytes));
    // Nothing from the cube is trusted until a fully valid piece-state message decrypts: with a wrong
    // address, random bytes can look like a turn or a battery reading, but never like a valid cube state.
    let junk = 0, gapTimer = null, gapTries = 0;
    const wrongAddress = () => {
      // Only conclude the address is wrong if the cube is talking but nothing decodes. Silence just means a weak link.
      if (verified || !GC.connected || GC.drv !== drv) return;
      if (junk < 3) { drv.state(); setTimeout(wrongAddress, 3000); return; }
      delete cubeMacs()[GC.device.id]; save();
      GC.manual = true; disconnectQuiet();
      toast("Couldn't read the cube with that Bluetooth address. Check it and press Connect cube to enter it again.", 9000);
    };
    // Turns wait while a missed one is re-sent. If the resend gets lost too, ask again, then stop waiting.
    function watchGap() {
      if (!st.buf.length) { clearTimeout(gapTimer); gapTimer = null; gapTries = 0; return; }
      if (gapTimer) return;
      gapTimer = setTimeout(() => {
        gapTimer = null;
        if (!st.buf.length || GC.drv !== drv) { gapTries = 0; return; }
        if (++gapTries <= 4) { const r = GanCube.release4(st); if (r.request) send(r.request); watchGap(); return; }
        gapTries = 0;
        const r = GanCube.skipGap4(st);
        r.moves.forEach(m => onMove({ f: ORIENT.colorToHome[m.color], n: m.dir ? 3 : 1 }, 'cube'));
        GC.missed = (GC.missed || 0) + 1;
        toast('A turn got lost over Bluetooth, so the on-screen cube may be off. Solve it and press "My cube is solved".', 7000);
        watchGap();
      }, 350);
    }
    async function pickService(server) {
      try { return [2, await server.getPrimaryService(GanCube.SERVICE), GanCube.STATE, GanCube.CMD]; } catch (e) { /* not gen 2 */ }
      if (GAN_GEN4_ON) { try { return [4, await server.getPrimaryService(GanCube.GEN4.SERVICE), GanCube.GEN4.STATE, GanCube.GEN4.CMD]; } catch (e) { /* not gen 4 */ } }
      let found = [];
      try { found = (await server.getPrimaryServices()).map(x => x.uuid); } catch (_) { /* none visible */ }
      const g = found.includes(GanCube.NEWER_SERVICES[0]) ? 'Gen3' : found.includes(GanCube.GEN4.SERVICE) ? 'Gen4' : 'unknown';
      console.warn('[cubelab] GAN cube services:', found, 'protocol:', g);
      GC.ganUnsupported = { name: GC.device.name, gen: g, found };
      throw Object.assign(new Error('cancel: unsupported GAN protocol ' + g), { name: 'NotSupportedError' });
    }
    const drv = {
      kind: 'gan', mac,
      async setup(server) {
        const [g, svc, stateId, cmdId] = await pickService(server);
        gen = g; drv.gen = g;
        const rx = await svc.getCharacteristic(stateId);
        GC.tx = await svc.getCharacteristic(cmdId);
        st = { lastSerial: -1, buf: [] }; verified = false;
        listen(rx, bytes => {
          if (bytes.length < 16) return;
          const plain = codec.decrypt(bytes);
          const ev = gen === 4 ? GanCube.parse4(plain, st) : GanCube.parse(plain, st);
          if (!verified) {
            if (ev.type === 'invalid') junk++;
            if (ev.type !== 'facelets') { st.lastSerial = -1; st.buf = []; return; }
            verified = true;
          }
          if (ev.request) send(ev.request);
          if (gen === 4) watchGap();
          if (ev.type === 'moves') {
            ev.moves.forEach(m => onMove({ f: ORIENT.colorToHome[m.color], n: m.dir ? 3 : 1 }, 'cube'));
            if (ev.lost) requestState();
          }
          else if (ev.type === 'facelets') {
            const full = ganState(ev);
            if (full ? onCubeFull(full) : onCubeState(ev.solved)) {
              // the app now matches the cube as of this report: drop held turns, count from here
              st.buf = []; if (ev.serial != null) st.lastSerial = ev.serial & 0xff;
              clearTimeout(gapTimer); gapTimer = null; gapTries = 0;
            }
          }
          else if (ev.type === 'battery') setBattery(ev.level);
          else if (ev.type === 'disconnect') GC.device.gatt.disconnect();
        });
        await rx.startNotifications();
        setTimeout(() => { if (!verified && GC.drv === drv) drv.state(); }, 1500);
        setTimeout(wrongAddress, 3500);
      },
      state() { send(gen === 4 ? GanCube.CMD4.facelets() : GanCube.command(GanCube.REQ.facelets)); },
      gap: () => st.buf.length,
      battery() { send(gen === 4 ? GanCube.CMD4.battery() : GanCube.command(GanCube.REQ.battery)); },
    };
    return drv;
  }
  const GAN_GEN4_ON = false;   // Gen4 (i Carry E, 12 ui Maglev…) is switched off for now; set to true to bring it back
  const cubeMacs = () => store.settings.cubeMacs || (store.settings.cubeMacs = {});
  // A GAN cube's address: remembered, else read from its advertisement, else asked for once
  async function ganAddress(device) {
    const known = cubeMacs()[device.id];
    if (known) return known;
    if (device.watchAdvertisements) {
      const ctl = new AbortController();
      const mac = await new Promise(res => {
        const done = m => { clearTimeout(timer); GC.macWait = null; res(m); };
        const timer = setTimeout(() => done(null), 8000);
        GC.macWait = done;
        device.watchAdvertisements({ signal: ctl.signal }).catch(() => done(null));
      });
      try { ctl.abort(); } catch (e) { /* fine */ }
      if (mac) return mac;
    }
    if (GC.quiet) throw Object.assign(new Error('cancel: address needed'), { name: 'NotFoundError' });   // never pop up a prompt during background reconnects
    const typed = await askMac(device);
    if (!typed) throw Object.assign(new Error('cancel: no address'), { name: 'NotFoundError' });
    cubeMacs()[device.id] = typed; save();
    return typed;
  }
  function askMac(device) {
    return new Promise(res => {
      const m = $('#macModal'), inp = $('#macInput'), err = $('#macErr');
      $('#macName').textContent = device.name || 'your GAN cube';
      inp.value = ''; err.hidden = true; m.hidden = false;
      setTimeout(() => inp.focus(), 50);
      const finish = v => { m.hidden = true; $('#macForm').onsubmit = null; $('#macCancel').onclick = null; res(v); };
      $('#macForm').onsubmit = e => {
        e.preventDefault();
        const v = GanCube.normMac(inp.value);
        if (!v) { err.hidden = false; inp.focus(); return; }
        finish(v);
      };
      $('#macCancel').onclick = () => finish(null);
    });
  }
  function listen(rx, fn) {
    if (rx.__cubelab) rx.removeEventListener('characteristicvaluechanged', rx.__cubelab);
    rx.__cubelab = e => { const v = e.target.value; fn(new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))); };
    rx.addEventListener('characteristicvaluechanged', rx.__cubelab);
    GC.rx = rx;
  }
  function setBattery(level) {
    GC.battery = level;
    if (GC.battery <= 15 && !GC.lowWarned) { GC.lowWarned = true; toast(`${GC.name} battery is at ${GC.battery}%. Charge it soon.`, 6000); }
    if (GC.battery > 25) GC.lowWarned = false;
    render();
  }
  function disconnectQuiet() { clearTimeout(GC.retryTimer); stopWatching(); GC.reconnecting = false; try { GC.device.gatt.disconnect(); } catch (e) { /* closed */ } render(); }
  // Quiet attempt with no picker; on failure, wait for the cube to advertise (it does when you turn it).
  async function tryConnect(quiet) {
    if (!GC.device || GC.connected || GC.connecting) return GC.connected;
    GC.connecting = true; GC.quiet = !!quiet; render();
    try { await openGatt(); return true; }
    catch (e) { GC.connecting = false; if (!quiet) toast(btError(e) || 'Could not connect', 6000); waitForCube(); render(); return false; }
  }
  async function waitForCube() {
    if (!GC.device || GC.manual || GC.connected) return;
    GC.waiting = true;
    if (GC.device.watchAdvertisements && !GC.watch) {
      try { GC.watch = new AbortController(); await GC.device.watchAdvertisements({ signal: GC.watch.signal }); }
      catch (e) { GC.watch = null; }
    }
    render();
  }
  function stopWatching() { if (GC.watch) { try { GC.watch.abort(); } catch (e) { /* fine */ } GC.watch = null; } GC.waiting = false; }
  function onDisconnect() {
    const wasConnected = GC.connected;
    GC.connected = false; GC.tx = null;
    clearInterval(GC.battTimer);
    if (GC.manual || !wasConnected) { render(); return; }
    // Unexpected drop: retry quietly, then wait for the cube to wake
    GC.reconnecting = true; GC.retry = 0;
    scheduleRetry();
    render();
  }
  function scheduleRetry() {
    const delays = [1200, 2000, 3000, 5000, 8000];   // give the OS time to finish closing the old link first
    clearTimeout(GC.retryTimer);
    if (GC.retry >= delays.length) { GC.reconnecting = false; toast(`${GC.name || 'Cube'} went to sleep. Turn it and it will reconnect.`, 5000); waitForCube(); render(); return; }
    GC.retryTimer = setTimeout(async () => {
      if (GC.manual || GC.connected) return;
      try { GC.connecting = true; GC.quiet = true; render(); await openGatt(); }
      catch (e) { GC.connecting = false; GC.retry++; scheduleRetry(); render(); }
    }, delays[GC.retry]);
  }
  function disconnect() {
    GC.manual = true; GC.reconnecting = false;
    clearTimeout(GC.retryTimer); stopWatching();
    if (GC.device && GC.device.gatt.connected) GC.device.gatt.disconnect();
    toast('Cube disconnected');
    render();
  }
  // On load: reconnect to the cube this browser already has permission for, without the picker.
  async function autoConnect() {
    if (!navigator.bluetooth || !navigator.bluetooth.getDevices) return;
    try {
      const ds = await navigator.bluetooth.getDevices();
      const d = ds.find(x => x.id === store.settings.cubeId) || ds.find(x => CUBE_NAME.test(x.name || ''));
      if (!d) return;
      attach(d);
      GC.name = shortName(d.name);
      await tryConnect(true);
    } catch (e) { console.warn('[Cubelab] auto-connect:', e); }
  }
  async function write(bytes) {
    if (!GC.tx) return;
    try { await GC.tx.writeValue(Uint8Array.from(bytes)); } catch (e) { /* busy; next request will retry */ }
  }
  function requestState() { GC.reqSerial = T.serial; if (GC.drv) GC.drv.state(); }
  function scheduleStateCheck() {
    clearTimeout(GC.checkTimer);
    GC.checkTimer = setTimeout(requestState, 700);
  }

  // Frames: 0x2a, length, type, payload..., checksum, 0x0d, 0x0a
  function onBytes(bytes) {
    for (const b of bytes) GC.buf.push(b);
    while (GC.buf.length >= 5) {
      const s = GC.buf.indexOf(0x2a);
      if (s < 0) { GC.buf.length = 0; return; }
      if (s > 0) GC.buf.splice(0, s);
      const L = GC.buf[1];
      let end = -1;
      for (const t of [L + 4, L + 2, L + 3, L + 5, L + 6]) {
        if (t >= 5 && t <= GC.buf.length && GC.buf[t - 2] === 0x0d && GC.buf[t - 1] === 0x0a) { end = t; break; }
      }
      if (end < 0) {
        const n = GC.buf.length;
        if (GC.buf[n - 2] === 0x0d && GC.buf[n - 1] === 0x0a) end = n;
        else if (n > 512) { GC.buf.splice(0, 1); continue; }
        else return;
      }
      handleFrame(GC.buf.splice(0, end));
    }
  }
  function handleFrame(f) {
    const type = f[2], p = f.slice(3, f.length - 3);
    if (type === 1) {
      for (let i = 0; i + 1 <= p.length; i += 2) {
        const b = p[i];
        const color = b >> 1;
        if (color > 5) continue;
        onMove({ f: ORIENT.colorToHome[color], n: (b & 1) ? 3 : 1 }, 'cube');
      }
    } else if (type === 2 && p.length >= 54) {
      let solved = true;
      for (let a = 0; a < 6 && solved; a++) for (let i = 1; i < 9; i++) if (p[a * 9 + i] !== p[a * 9]) { solved = false; break; }
      onCubeState(solved);
    } else if (type === 5 && p.length) {
      setBattery(p[0]);
    }
  }
  // A GAN facelets report → the app's sticker array (home faces), whatever way the user holds the cube
  function ganState(ev) {
    if (!ev.cp) return null;
    const f = GanCube.facelets(ev.cp, ev.co, ev.ep, ev.eo);
    const home = k => ORIENT.colorToHome[GanCube.FACE_COLOR[k]];
    const X = C.N[home(1)], Y = C.N[home(0)], Z = C.N[home(2)];      // the cube's R, U, F axes in app space
    const map = v => [0, 1, 2].map(j => v[0] * X[j] + v[1] * Y[j] + v[2] * Z[j]);
    const key = (p, n) => p.join() + '|' + n.join();
    const idx = new Map(C.STICKERS.map((x, i) => [key(x.pos, x.n), i]));
    const out = new Array(54);
    for (let i = 0; i < 54; i++) {
      const g = GanCube.faceletGeometry(i), j = idx.get(key(map(g.pos), map(g.n)));
      if (j == null) return null;
      out[j] = home(f[i]);
    }
    // sanity: 9 of each colour, centres in place
    const counts = [0, 0, 0, 0, 0, 0]; out.forEach(v => counts[v]++);
    if (counts.some(c => c !== 9) || [0, 1, 2, 3, 4, 5].some(fc => out[fc * 9 + 4] !== SOLVED[fc * 9 + 4])) return null;
    return out;
  }
  // The cube told us its exact state: adopt it if the app has drifted (lost turn, connected mid-solve, …)
  function onCubeFull(S) {
    const fresh = GC.reqSerial === T.serial;
    GC.first = false;
    if (!fresh) return false;                             // turns since we asked; the next check will catch up
    if (T.known && C.sameState(S, T.state)) return true;
    const wasKnown = T.known;
    if (C.isSolved(S)) { resetSolved(wasKnown ? 'Re-synced with your cube: solved' : 'Cube is solved, ready to go', true); return true; }
    // Mid-drill corrections would confuse the drill's own bookkeeping; there, only a solved cube re-syncs.
    if (wasKnown && !SPEEDY()) return false;
    if (SPEEDY() && SP && SP.phase === 'solve') { T.state = S; render(); return true; }
    let sol = null;
    try { sol = Solver.solve(S, { maxLen: 22, ms: 300 }); } catch (e) { console.warn('[Cubelab] resync solve failed', e); }
    T.state = S; T.known = true;
    T.hist = sol ? C.simplify(C.invert(sol)) : [];
    GC.resyncs = (GC.resyncs || 0) + 1;
    toast(wasKnown ? 'Re-synced with your cube' : 'Read your cube’s state, ready to go');
    if (SPEEDY() && SP && SP.phase === 'scramble' && C.sameState(T.state, SP.target)) enterInspect();
    render();
    return true;
  }
  function onCubeState(solved) {
    const fresh = GC.reqSerial === T.serial; // no turns since we asked
    const first = GC.first; GC.first = false;
    if (!fresh) return false;
    if (solved && (!T.known || !C.isSolved(T.state))) { resetSolved(T.known ? 'Re-synced with cube: solved' : 'Cube is solved, ready to go', true); return true; }
    else if (!solved && first && C.isSolved(T.state)) {
      T.known = false; render();
    }
  }

  // ---------------------------------------------------------------- virtual cube (keyboard)
  const KEYMAP = { i: [1, 1], k: [1, 3], j: [0, 1], f: [0, 3], h: [2, 1], g: [2, 3], d: [4, 1], e: [4, 3], s: [3, 1], l: [3, 3], w: [5, 1], o: [5, 3] };
  document.addEventListener('keydown', e => {
    if ((e.target.closest && e.target.closest('input, textarea, select')) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const k = KEYMAP[e.key.toLowerCase()];
    if (k) { e.preventDefault(); onMove({ f: k[0], n: k[1] }, 'key'); }
  });

  // ---------------------------------------------------------------- keyboard shortcuts
  // Any element with data-key="x" gets a keycap and is clicked by that key while it's visible.
  // Lowercase = plain key, uppercase = Shift+key. data-key-cycle on a segmented control steps to the next option.
  // The turn letters in KEYMAP are never used here, so turning the cube from the keyboard always works.
  const KEY_LABEL = { Enter: '↵', Escape: 'esc', Delete: 'del', ArrowLeft: '←', ArrowRight: '→', ' ': 'space' };
  const keyLabel = k => KEY_LABEL[k] || (/^[A-Z]$/.test(k) ? '⇧' + k : k.toUpperCase());
  const keyAria = k => k === ' ' ? 'Space' : /^[A-Z]$/.test(k) ? 'Shift+' + k : k.length === 1 ? k.toUpperCase() : k;
  const keycap = k => `<kbd class="kc" aria-hidden="true">${esc(keyLabel(k))}</kbd>`;
  function paintKeys() {
    document.querySelectorAll('[data-key]').forEach(el => {
      const k = el.dataset.key;
      const cap = [...el.children].find(c => c.classList && c.classList.contains('kc'));
      if (cap && cap.dataset.for === k) return;
      if (cap) cap.remove();
      el.insertAdjacentHTML('beforeend', keycap(k));
      el.lastElementChild.dataset.for = k;
      el.setAttribute('aria-keyshortcuts', keyAria(k));
    });
  }
  let paintQueued = false;
  new MutationObserver(() => { if (!paintQueued) { paintQueued = true; requestAnimationFrame(() => { paintQueued = false; paintKeys(); }); } })
    .observe(document.body, { childList: true, subtree: true });
  const isShown = el => el.getClientRects().length > 0 && !el.closest('[hidden]');
  function openLayer() { return [...document.querySelectorAll('.modal')].find(m => !m.hidden); }
  function pressKey(el) {
    el.classList.add('kc-hit'); setTimeout(() => el.classList.remove('kc-hit'), 160);
    if (el.hasAttribute('data-key-cycle')) {
      const opts = [...el.querySelectorAll('button')].filter(b => !b.disabled);
      const cur = opts.findIndex(b => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true');
      (opts[(cur + 1) % opts.length] || opts[0])?.click();
    } else if (el.matches('label')) el.querySelector('input')?.click();
    else el.click();
  }
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const t = e.target;
    if (t.closest && t.closest('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]')) return;
    const layer = openLayer();
    let key = e.key;
    const find = k => [...(layer || document).querySelectorAll('[data-key]')]
      .filter(el => el.dataset.key === k && isShown(el) && !el.disabled && (layer || !el.closest('.modal')));
    let hits = find(key);
    if (!hits.length && key === 'Backspace') hits = find('Delete');
    if (!hits.length) {
      // a dialog is open: don't let stray letters turn the cube behind it
      if (layer && KEYMAP[key.toLowerCase()]) e.stopImmediatePropagation();
      return;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) pressKey(hits[0]);
  }, true);

  const TURN_ROWS = [['R', 'i', 'k'], ['U', 'j', 'f'], ['F', 'h', 'g'], ['L', 'd', 'e'], ['D', 's', 'l'], ['B', 'w', 'o']];

  // The full list, for the ? sheet
  const SHORTCUTS = [
    ['Everywhere', [['1 – 5', 'Path, Alg trainer, Speed solve, Sequences, Versus', ['1', '5']], ['c', 'Connect or disconnect the cube'], ['0', 'My cube is solved'],
      ['n', 'Notation key'], ['t', 'Appearance: auto, dark, light'], [',', 'Settings'], ['?', 'This list'], ['Escape', 'Close a window']]],
    ['Alg trainer', [['m', 'Learn or Recall'], ['v', 'Reveal the algorithm'], ['x', 'Skip the case'], ['u', 'Use my own alg'],
      ['P', 'PLL'], ['O', 'OLL'], ['M', 'My algs'], ['U', 'Random AUF on or off'], ['R', 'Repeat case on or off'], ['A', 'Rotation: all'], ['S', 'Rotation: only shown'], ['N', 'Rotation: none']]],
    ['Speed solve', [['r', 'New scramble'], ['p', 'Predicted time details'], ['I', '15 s inspection on or off'], ['v', 'Details of your latest solve']]],
    ['Solve details', [['ArrowLeft', 'Previous solve', null, 'ArrowRight'], ['2', '+2 penalty'], ['d', 'DNF'], ['c', 'Copy the scramble'], ['Delete', 'Delete the solve']]],
    ['Sequences', [['m', 'Full solve or Recognition'], ['r', 'New scramble'], ['a', 'Same cases again'], ['G', 'Guide cross + F2L'], ['C', 'Show target cases'],
      ['A', 'Show algorithms'], ['W', 'Focus on slow cases'], ['p', 'Recognition: OLL, PLL or both'], ['v', 'Recognition: show the case'], ['Enter', 'Recognition: next case']]],
    ['Versus', [['r', 'Race or rematch'], ['b', 'Different opponent'], ['q', 'Give up, leave, or back to lobby']]],
    ['Path', [['p', 'Practise your current step']]],
    ['Turn the cube from the keyboard', TURN_ROWS.map(([f, cw, ccw]) => [cw, `${f}   (and ${ccw.toUpperCase()} for ${f}′)`, null, ccw])],
  ];
  function renderKeysSheet() {
    $('#keysBody').innerHTML = SHORTCUTS.map(([title, rows]) => `<section><h4>${esc(title)}</h4><dl>${rows.map(([k, label, range, alt]) =>
      `<dt>${range ? keycap(range[0]) + '<span class="kc-to">–</span>' + keycap(range[1]) : keycap(k) + (alt ? keycap(alt) : '')}</dt><dd>${esc(label)}</dd>`).join('')}</dl></section>`).join('');
  }
  function openKeysSheet() { renderKeysSheet(); setLayer($('#keysModal'), true); $('#keysClose').focus(); }
  window.addEventListener('keydown', e => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || openLayer()) return;
    if (e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]')) return;
    e.preventDefault(); openKeysSheet();
  });
  $('#keysClose').addEventListener('click', () => { setLayer($('#keysModal'), false); });
  $('#keysModal').addEventListener('click', e => { if (e.target.id === 'keysModal') setLayer($('#keysModal'), false); });

  // ---------------------------------------------------------------- UI
  // Line icons (Lucide-style), never emoji.
  const svgIcon = d => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    check: svgIcon('<path d="M20 6 9 17l-5-5"/>'),
    x: svgIcon('<path d="M18 6 6 18M6 6l12 12"/>'),
    lock: svgIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
    star: svgIcon('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
  };

  // Motion only when something actually changed: re-adding the class restarts the animation.
  const seen = { lastResult: null, spResult: null }; // results animate even the first time
  function play(el, slot, key, cls) {
    if (!el || seen[slot] === key) return false;
    const first = !(slot in seen);
    seen[slot] = key;
    if (first) return false; // nothing animates on page load
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    return true;
  }
  // Chips: pop the newly current chip, settle the ones just completed.
  function playChips(container, slot, scopeKey) {
    if (!container) return;
    const chipsEls = [...container.querySelectorAll('.mv')];
    const cur = chipsEls.findIndex(c => c.classList.contains('current'));
    const prev = seen[slot];
    seen[slot] = { scope: scopeKey, cur };
    if (!prev || prev.scope !== scopeKey || cur === prev.cur) return;
    if (cur >= 0) chipsEls[cur].classList.add('a-pop');
    if (prev.cur >= 0 && (cur > prev.cur || cur < 0)) {
      const end = cur < 0 ? chipsEls.length : cur;
      for (let i = prev.cur; i < end; i++) chipsEls[i].classList.add('a-done');
    }
  }
  function announce(msg) { const el = $('#sr'); el.textContent = ''; requestAnimationFrame(() => { el.textContent = msg; }); }

  // Popovers and dialogs use transitions, so a close can be reversed mid-way.
  function setLayer(el, open) {
    clearTimeout(el._hideT);
    if (open) { el.hidden = false; void el.offsetWidth; el.classList.add('open'); }
    else { el.classList.remove('open'); el._hideT = setTimeout(() => { if (!el.classList.contains('open')) el.hidden = true; }, 220); }
  }

  let toastTimer = 0;
  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2600);
  }
  function showBtHelp() { $('#btHelp').hidden = false; }

  const chips = (moves, orient, cls) => C.fmt(moves, orient).split(' ').filter(Boolean)
    .map((t, i) => `<span class="mv ${cls || ''} ${i === 0 ? 'first' : ''}">${esc(t)}</span>`).join('');
  const fmtT = t => t == null ? '—' : t.toFixed(2);

  function render() {
    syncOrient();
    renderHeader();
    const v = store.settings.view, vs = v === 'versus', speed = v === 'speed', path = v === 'path';
    document.querySelectorAll('.view-seg [data-view]').forEach(b => { b.classList.toggle('on', b.dataset.view === v); b.setAttribute('aria-pressed', b.dataset.view === v); });
    play({ train: $('#trainer'), speed: $('#speed'), versus: $('#speed'), path: $('#path'), seq: $('#seq') }[v], 'view', v, 'a-rise');
    $('#trainer').hidden = v !== 'train'; $('#libPane').hidden = v !== 'train';
    $('#speed').hidden = !(speed || vs); $('#timesPane').hidden = !speed; $('#vsPane').hidden = !vs;
    $('#path').hidden = !path; document.querySelector('main').classList.toggle('wide', path);
    $('#seq').hidden = v !== 'seq'; $('#seqPane').hidden = v !== 'seq';
    if (v === 'seq') { renderSeq(); return; }
    if (vs) { renderVersus(); return; }
    $('#vsLobby').hidden = true; $('#vsTop').hidden = true; $('.sp-top').hidden = false;
    $('#spControls').hidden = false; $('#btnNewScramble').hidden = false; $('#spResult').hidden = false;
    if (speed) { renderSpeed(); renderTimes(); return; }
    if (path) { renderPath(); return; }
    renderLibrary();
    renderTrainer();
  }

  function renderHeader() {
    const st = $('#cubeStatus');
    const batt = GC.battery != null ? ` · <span class="batt ${GC.battery <= 15 ? 'low' : ''}">${GC.battery}%</span>` : '';
    if (GC.connected) st.innerHTML = `<span class="dot on"></span>${esc(GC.name)}${batt}`;
    else if (GC.connecting || GC.reconnecting) st.innerHTML = `<span class="dot wait"></span>${GC.reconnecting || GC.name ? 'Reconnecting' : 'Connecting'}…`;
    else if (GC.waiting && GC.device) st.innerHTML = `<span class="dot wait"></span>${esc(GC.name || 'Cube')} asleep<span class="kb-hint"> · <span class="muted">turn it to connect</span></span>`;
    else st.innerHTML = `<span class="dot"></span>No cube<span class="kb-hint"> · <span class="muted">keyboard mode</span></span>`;
    st.title = GC.connected ? `${GC.device && GC.device.name || GC.name} is connected` : GC.waiting ? 'Your cube is remembered. Give it a turn to wake it and it reconnects by itself.' : '';
    const b = $('#btnConnect');
    const busy = GC.connecting || GC.reconnecting;
    b.textContent = GC.connected ? 'Disconnect' : GC.reconnecting ? 'Cancel' : busy ? 'Connecting…' : 'Connect cube';
    b.classList.toggle('primary', !GC.connected && !GC.reconnecting);
    b.classList.toggle('ghost', GC.connected || GC.reconnecting);
    b.disabled = busy && !GC.reconnecting;
    // Cube sends its own solved state; the manual button is only for keyboard mode or a lost sync
  }

  let libFilter = 'all';
  function renderLibrary() {
    const s = curSet();
    document.querySelectorAll('.set-tab').forEach(b => b.classList.toggle('on', b.dataset.set === store.settings.set));
    $('#pathBanner').hidden = !s.path;
    const auto = llAutoActive(), offer = !auto && store.settings.llAuto === false && !holdIsLL() && s.cases.length && s.cases.every(c => isLL(findCase(c.id) || c));
    $('#holdNote').hidden = !(auto || offer);
    if (auto) $('#holdNote').innerHTML = `${colorName(LL_TOP)} on top, ${colorName(LL_FRONT)} in front for last-layer algs. <button class="link" data-ll-auto="off">Use my hold instead</button>`;
    else if (offer) $('#holdNote').innerHTML = `Using your hold. <button class="link" data-ll-auto="on">Switch to yellow on top for last-layer algs</button>`;
    if (s.path) $('#pathBanner').innerHTML = `<div class="eyebrow">Path step</div><b>${esc(s.name)}</b><div class="muted small">${s.cases.filter(c => store.stats[c.id] && store.stats[c.id].mastered).length} of ${s.cases.length} mastered. ${MASTER_STREAK} clean recalls in a row masters a case.</div><button class="btn" data-view="path">Back to path</button>`;
    const groupsList = [...new Set(s.cases.map(c => c.group).filter(Boolean))];
    const hasTwo = s.cases.some(c => (c.tags || []).includes('2-look'));
    $('#groupFilters').innerHTML = ['all', ...(hasTwo ? ['2-look'] : []), ...groupsList]
      .map(g => `<button class="chip ${libFilter === g ? 'on' : ''}" data-filter="${esc(g)}">${g === 'all' ? 'All' : esc(g)}</button>`).join('');
    const sel = new Set(selectedIds());
    const visible = s.cases.filter(c => libFilter === 'all' || c.group === libFilter || (c.tags || []).includes(libFilter));
    $('#caseGrid').innerHTML = visible.map(c0 => {
      const c = findCase(c0.id) || c0;
      const st = store.stats[c.id];
      const rec = st ? st.recent.slice(-5) : [];
      const status = !st || !st.n ? 'new' : st.mastered ? 'good' : 'learning';
      const avg = avgOf(c.id);
      const active = D && D.c.id === c.id;
      return `<div class="case ${sel.has(c.id) ? 'sel' : ''} ${active ? 'active' : ''}" data-id="${esc(c.id)}" title="${esc(algOf(c))}">
        <label class="tick"><input type="checkbox" data-tick="${esc(c.id)}" ${sel.has(c.id) ? 'checked' : ''}></label>
        ${caseSVG(c, caseState(algOf(c)), 'thumb')}
        <div class="case-name"><span class="status ${status}"></span>${esc(c.name)}</div>
        <div class="case-stat">${st && st.n ? `${fmtT(avg)}s · ${st.n}×` : 'not tried'}</div>
        ${store.settings.set === 'Custom' ? `<button class="del" data-del="${esc(c.id)}" title="Delete" aria-label="Delete ${esc(c.name)}">${ICON.x}</button>` : ''}
      </div>`;
    }).join('') || `<p class="empty">${store.settings.set === 'Custom' ? 'Add your own algorithms below: ZBLL, COLL, F2L, anything.' : 'No cases.'}</p>`;
    // Collapsed by default; opens by itself only on an empty "My algs" tab.
    if (store.settings.set === 'Custom' && !store.custom.length) $('#customBox').open = true;
    $('#selCount').textContent = `${sel.size} of ${s.cases.length} in rotation`;
  }

  function renderTrainer() {
    renderTrainerContent();
    if (!D) return;
    play($('#casePic'), 'casePic', D.uid, 'a-in');
    play($('#caseInfo'), 'caseInfo', D.uid, 'a-rise');
    play($('#stage'), 'stage', D.uid + ':' + D.phase + ':' + T.known, 'a-rise');
    if (D.phase === 'setup') play($('#stage .moves.setup .mv.first'), 'setupFirst', D.uid + ':' + T.hist.length + ':' + JSON.stringify(T.hist.slice(-1)), 'a-pop');
    else playChips($('#stage .moves.alg'), 'algChips', D.uid);
  }
  function renderTrainerContent() {
    const casePic = $('#casePic'), info = $('#caseInfo'), stage = $('#stage');
    $('#liveCube').innerHTML = isoSVG(T.state, 'live') + `<div class="live-label">${T.known ? 'Your cube' : 'Your cube (unknown)'}</div>`;
    document.querySelectorAll('[data-mode]').forEach(b => { b.classList.toggle('on', b.dataset.mode === store.settings.mode); b.setAttribute('aria-pressed', b.dataset.mode === store.settings.mode); });
    $('#optAuf').checked = store.settings.auf; $('#optRepeat').checked = store.settings.repeat;
    renderLast();
    renderSession();
    if (!D) {
      casePic.innerHTML = ''; info.innerHTML = '<h2>Pick some cases</h2><p class="muted">Tick cases in the library to put them into rotation.</p>';
      stage.innerHTML = ''; return;
    }
    const c = D.c, st = store.stats[c.id];
    casePic.innerHTML = caseSVG(c, D.caseState, 'big');
    const phaseName = { setup: 'Set up', ready: 'Ready', solve: 'Solve' }[D.phase];
    info.innerHTML = `
      <div class="eyebrow">${esc(curSet().name)}${c.group ? ' · ' + esc(c.group) : ''}</div>
      <h2>${esc(c.name)}</h2>
      <div class="phase phase-${D.phase}">${T.known ? phaseName : 'Waiting'}</div>
      <div class="mini-stats">
        <div><b>${fmtT(avgOf(c.id))}</b><span>avg of last 5</span></div>
        <div><b>${fmtT(st && st.best)}</b><span>best clean</span></div>
        <div><b>${st && st.mastered ? `<span class="star">${ICON.star}</span>` : `${(st && st.streak) || 0}/${MASTER_STREAK}`}</b><span>${st && st.mastered ? 'mastered' : 'recall streak'}</span></div>
        <div><b>${st ? st.n : 0}</b><span>attempts</span></div>
      </div>`;

    if (!T.known) {
      stage.innerHTML = `<div class="callout warn"><b>Solve your cube first.</b> Your cube says it isn't solved, so I can't tell you how to set up the case yet.
        Solve it and I'll notice, or press <i>My cube is solved</i> if it already is.</div>`;
      return;
    }
    if (D.phase === 'setup') {
      const plan = C.simplify(C.invert(T.hist).concat(D.setup));
      stage.innerHTML = `
        <div class="step-label"><button class="link" data-notation>What do the letters mean?</button><span class="num">1</span> Set up the case. Hold ${colorName(ORIENT.homeToColor[0])} on top, ${colorName(ORIENT.homeToColor[2])} in front, and turn:</div>
        <div class="moves setup">${chips(plan)}</div>
        <div class="muted small">${plan.length} turn${plan.length === 1 ? '' : 's'} left. The list updates as you turn, so a wrong turn just adds its undo.</div>`;
      return;
    }
    const showAlg = store.settings.mode === 'learn' || D.revealed;
    const p = D.phase === 'ready' ? { done: 0 } : D.progress;
    const toks = D.tokens.map(t => {
      let cls = '';
      const done = t.rot ? p.done > t.groupEnd || (p.done === t.groupEnd && p.done === D.groups.length) : p.done >= t.groupEnd;
      const current = !done && (t.rot ? p.done === t.groupEnd : p.done === t.groupEnd - 1);
      if (done) cls = 'done'; else if (current) cls = p.partial ? 'current partial' : 'current';
      if (t.rot) cls += ' rot';
      if (t.auf) cls += ' auf';
      return `<span class="mv ${cls}">${esc(t.text)}</span>`;
    }).join('');
    let fb = '';
    if (D.phase === 'ready') fb = `<div class="muted small">The timer starts on your first turn.</div>`;
    else if (p.off && showAlg) fb = `<div class="callout bad">Off track. Undo with <span class="moves inline">${chips(p.off, D.groupOrient[p.done], 'fix')}</span> then carry on from the highlighted move.</div>`;
    else if (p.partial && showAlg) fb = `<div class="muted small">Finish this turn: <span class="moves inline">${chips(p.partial, D.groupOrient[p.done])}</span></div>`;
    else if (!showAlg && D.phase === 'solve') fb = `<div class="muted small">${D.qt} turns so far. Stuck? Press <i>Reveal</i>.</div>`;
    stage.innerHTML = `
      <div class="step-label"><button class="link" data-notation>Notation key</button><span class="num">2</span> ${D.phase === 'ready' ? 'Case is set. Now solve it' : 'Solving'}${D.auf ? ' (starts with an AUF)' : ''}</div>
      <div class="timer-row"><div id="timer" class="timer">${D.phase === 'solve' ? ((now() - D.t0) / 1000).toFixed(2) : '0.00'}</div>
        <div class="muted small">${D.qtmTarget} quarter turns expected</div></div>
      <div class="moves alg ${showAlg ? '' : 'hidden-alg'}">${showAlg ? toks : D.tokens.map(() => '<span class="mv blank">·</span>').join('')}</div>
      ${fb}`;
  }

  function renderLast() {
    const el = $('#lastResult');
    if (!lastResult) { el.innerHTML = ''; return; }
    queueMicrotask(() => play(el, 'lastResult', lastResult, 'a-rise'));
    const r = lastResult;
    const extra = r.qt - r.target;
    el.innerHTML = `<div class="result ${r.clean ? 'clean' : 'messy'}">
      <div class="rt">${fmtT(r.t)}<small>s</small></div>
      <div><b>${esc(r.c.name)}</b> · ${r.qt} turns${extra > 0 ? ` (+${extra})` : ''} · ${r.t > 0 ? (r.qt / r.t).toFixed(1) : '—'} TPS<br>
      <span>${r.viaSync ? 'Finished (re-synced with cube)' : r.clean ? (r.mode === 'recall' ? 'Clean recall' : 'Clean') : (r.mode === 'recall' ? 'Needed a reveal' : 'Went off track')}</span></div></div>`;
  }
  function renderSession() {
    $('#sessionList').innerHTML = session.slice(0, 12).map(r =>
      `<li><span>${esc(r.c.name)}</span><span class="${r.clean ? 'ok' : 'warn'}">${fmtT(r.t)}</span></li>`).join('') || '<li class="muted">No solves yet</li>';
  }

  // ---------------------------------------------------------------- speed solve UI
  const holdText = () => `Hold ${colorName(ORIENT.homeToColor[0])} on top and ${colorName(ORIENT.homeToColor[2])} in front`;
  const SPLIT_NAMES = ['Cross', 'F2L', 'OLL', 'PLL'];
  function splitParts(sp, total) {
    const cum = [sp.cross, sp.f2l, sp.oll, total];
    return cum.map((c, i) => ({ name: SPLIT_NAMES[i], cum: c, seg: c == null ? null : c - (i ? cum[i - 1] || 0 : 0) }));
  }
  function splitsHTML(sp, total) {
    return `<div class="splits">${splitParts(sp, total).map(p => `<div class="split ${p.cum == null ? 'pending' : ''}">
      <span>${p.name}</span><b>${p.seg == null ? '—' : fmtMs(p.seg)}</b>${p.cum != null ? `<i>@${fmtMs(p.cum)}</i>` : ''}</div>`).join('')}</div>`;
  }

  function renderSpeed() {
    renderSpeedContent();
    if (!SP) return;
    play($('#spStage'), 'spStage', SP.moves.map(m => m.f + '' + m.n).join('') + SP.phase + T.known, 'a-rise');
    play($('#spTarget'), 'spTarget', SP.moves.map(m => m.f + '' + m.n).join(''), 'a-in');
    if (SP.phase === 'scramble') playChips($('#spStage .moves.scramble'), 'scrChips', SP.moves.map(m => m.f + '' + m.n).join(''));
    if (SP.phase === 'solve') {
      const filled = Object.values(SP.splits).filter(v => v != null).length;
      const prev = seen.splits;
      seen.splits = filled;
      if (prev != null && filled > prev) [...document.querySelectorAll('#spStage .split')].slice(prev, filled).forEach(el => el.classList.add('a-pop'));
    } else seen.splits = 0;
  }
  function renderSpeedContent() {
    if (!SP) makeScramble();
    $('#spLive').innerHTML = isoSVG(T.state, 'live');
    $('#spLiveLabel').textContent = T.known ? 'Your cube' : 'Your cube (unknown)';
    $('#spTarget').innerHTML = isoSVG(SP.target, 'live');
    $('#optInspect').checked = store.settings.inspection;
    renderSpeedResult();
    const stage = $('#spStage');
    if (!T.known) {
      stage.innerHTML = `<div class="callout warn"><b>Solve your cube first.</b> Your cube says it isn't solved, so I can't guide the scramble yet.
        Solve it and I'll notice, or press <i>My cube is solved</i> if it already is.</div>`;
      return;
    }
    if (SP.phase === 'scramble') {
      const plan = C.simplify(C.invert(T.hist).concat(SP.moves));
      const p = matchGroups(plan, SP.groups);
      let doneMoves = 0;
      const chipsHtml = SP.groups.map((g, gi) => g.map(m => {
        let cls = '';
        if (gi < p.done) { cls = 'done'; doneMoves++; } else if (gi === p.done) cls = 'current' + (p.partial ? ' partial' : '');
        return `<span class="mv ${cls}">${C.fmt([m])}</span>`;
      }).join('')).join('');
      const fresh = !T.hist.length || p.done > 0 || p.partial;
      stage.innerHTML = `
        <div class="step-label">${predChip()}<span class="num">1</span> Scramble. ${holdText()}, and turn:</div>
        ${predDetail()}
        ${p.off ? `<div class="callout bad" style="margin-bottom:12px">${fresh ? 'Wrong turn.' : 'Your cube is not solved yet.'} First do <span class="moves inline">${chips(p.off, null, 'fix')}</span> then continue with the highlighted move.</div>` : ''}
        <div class="moves scramble">${chipsHtml}</div>
        <div class="muted small">${doneMoves} of ${SP.moves.length} turns done${p.partial ? `. Finish this turn: <span class="moves inline">${chips(p.partial)}</span>` : ''}. Compare with the picture on the left when you're done.</div>`;
      return;
    }
    if (SP.phase === 'inspect') {
      const insp = store.settings.inspection;
      stage.innerHTML = `
        <div class="step-label">${predChip()}<span class="num">2</span> Scrambled! ${insp ? 'Inspection is running.' : 'Take a look,'} The timer starts on your first turn.</div>
        ${predDetail()}
        <div id="spTimer" class="big-timer ${insp ? 'insp' : 'ready'}">${insp ? '15' : '0.00'}</div>
        <div class="muted small">${holdText()} to start, or turn it however you like: the timer only cares about turns.</div>`;
      if (insp) speedTick();
      return;
    }
    stage.innerHTML = `
      <div class="step-label"><span class="num">3</span> Solving${SP.penalty === 2 ? ' <span class="phase phase-setup">+2 inspection</span>' : SP.penalty === 'DNF' ? ' <span class="phase phase-setup">DNF: inspection over 17 s</span>' : ''}</div>
      <div id="spTimer" class="big-timer">${fmtMs(now() - SP.t0)}</div>
      <div class="muted small">${SP.qt} turns</div>
      ${paceHTML()}
      ${splitsHTML(SP.splits, null)}`;
  }


  // ---- Pace bar: your clock against the predicted splits for this scramble
  function paceInfo(el) {
    const P = SP.pred, sp = SP.splits;
    let c = 0; const pc = P.parts.map(v => (c += v));                // predicted cumulative splits
    const done = [sp.cross, sp.f2l, sp.oll].filter(v => v != null);
    const k = done.length;                                          // steps finished so far
    let delta = k ? done[k - 1] - pc[k - 1] : 0;                    // + behind, − ahead
    if (el > pc[k] + Math.max(0, delta)) delta = el - pc[k];        // still in this step past its predicted end
    return { pc, k, delta, done };
  }
  function paceHTML() {
    const P = SP && SP.pred;
    if (!P || !P.total || SP.phase !== 'solve') return '';
    const scale = (P.total + P.sd) * 1.15, pct = v => Math.min(100, v / scale * 100).toFixed(2);
    let c = 0;
    const bands = P.parts.map((v, k) => { const a = c; c += v; return `<div class="pace-band" style="left:${pct(a)}%;width:${(pct(c) - pct(a)).toFixed(2)}%;background:var(${STEP_VAR[k]})" title="Predicted ${SPLIT_NAMES[k]} by ${fmtMs(c)}"></div>`; }).join('');
    const marks = paceInfo(0).pc.slice(0, 3).map(v => `<div class="pace-mark" style="left:${pct(v)}%"></div>`).join('');
    const yours = [SP.splits.cross, SP.splits.f2l, SP.splits.oll].map((v, k) => v == null ? '' : `<div class="pace-you" style="left:${pct(v)}%;background:var(${STEP_VAR[k]})" title="Your ${SPLIT_NAMES[k]}: ${fmtMs(v)}"></div>`).join('');
    return `<div class="pace" id="pace" data-scale="${scale}">
      <div class="pace-row"><span class="pace-status" id="paceStatus">On pace</span><span class="muted">Projected <b id="paceProj">${fmtMs(P.total)}</b> · predicted ${fmtMs(P.total)}</span></div>
      <div class="pace-track">
        ${bands}
        <div class="pace-range" style="left:${pct(Math.max(0, P.total - P.sd))}%;width:${(pct(P.total + P.sd) - pct(Math.max(0, P.total - P.sd))).toFixed(2)}%"></div>
        <div class="pace-fill" id="paceFill"></div>
        ${marks}${yours}
        <div class="pace-target" style="left:${pct(P.total)}%"></div>
      </div>
      <div class="pace-legend">${P.parts.map((v, k) => { const d = SP.splits[['cross', 'f2l', 'oll'][k]]; const pcK = paceInfo(0).pc[k]; return `<span><i style="background:var(${STEP_VAR[k]})"></i>${SPLIT_NAMES[k]} ${k < 3 && d != null ? `<b class="${d <= pcK ? 'good' : 'bad'}">${d <= pcK ? '−' : '+'}${fmtMs(Math.abs(d - pcK))}</b>` : `<span class="muted">by ${fmtMs(pcK)}</span>`}</span>`; }).join('')}</div>
    </div>`;
  }
  function paceTick() {
    const box = $('#pace');
    if (!box || !SP || !SP.pred || !SP.pred.total) return;
    const el = now() - SP.t0, scale = +box.dataset.scale, info = paceInfo(el);
    $('#paceFill').style.transform = `scaleX(${Math.min(1, el / scale).toFixed(4)})`;
    const d = info.delta, st = $('#paceStatus');
    const state = Math.abs(d) < 500 ? 'on' : d < 0 ? 'ahead' : 'behind';
    st.className = 'pace-status ' + state;
    st.textContent = state === 'on' ? 'On pace' : `${fmtMs(Math.abs(d))} ${state}`;
    $('#paceProj').textContent = fmtMs(SP.pred.total + d);
    box.classList.toggle('over', el > SP.pred.total);
  }

  function renderSpeedResult() {
    const el = $('#spResult');
    const r = lastSpeed;
    if (!r) { el.innerHTML = ''; return; }
    queueMicrotask(() => play(el, 'spResult', r, 'a-rise'));
    const parts = splitParts(r.sp, r.t);
    el.innerHTML = `<div class="result clean" style="display:block">
      <div style="display:flex;gap:16px;align-items:center">
        <div class="rt">${fmtRec(r)}</div>
        <div>${r.qt} turns · ${r.t > 0 ? (r.qt / (r.t / 1000)).toFixed(1) : '—'} TPS${r.pred ? ` · predicted ${fmtMs(r.pred)} <b class="${valOf(r) <= r.pred ? 'good' : 'bad'}">${valOf(r) === Infinity ? '' : (valOf(r) <= r.pred ? '−' : '+') + fmtMs(Math.abs(valOf(r) - r.pred))}</b>` : ''}${r.sync ? ' · finished by cube re-sync' : ''}<br><span>${esc(r.scr)}</span></div>
      </div>
      <div class="splitbar">${parts.map(p => `<div style="flex:${Math.max(p.seg, 1)}" title="${p.name} ${fmtMs(p.seg)}"></div>`).join('')}</div>
      <div class="legend">${parts.map(p => `<span>${p.name} ${fmtMs(p.seg)}</span>`).join('')}</div>
    </div>`;
  }

  function renderTimes() {
    const list = store.speed.times;
    let bestAo5 = null;
    for (let i = 5; i <= list.length; i++) {
      const a = avgN(list.slice(0, i), 5);
      if (a != null && (bestAo5 == null || a < bestAo5)) bestAo5 = a;
    }
    const ok = list.filter(r => r.p !== 'DNF').map(valOf);
    const best = ok.length ? Math.min(...ok) : null;
    const mean = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
    const tpsList = list.map(tpsOf).filter(v => v != null);
    const last12 = list.slice(-12).map(tpsOf).filter(v => v != null);
    const turns12 = list.slice(-12).map(r => r.qt);
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const f1 = v => v == null ? '—' : v.toFixed(2);
    $('#spStats').innerHTML = [
      ['Best', fmtMs(best)], ['ao5', fmtMs(avgN(list, 5))], ['ao12', fmtMs(avgN(list, 12))],
      ['Best ao5', fmtMs(bestAo5)], ['Mean', fmtMs(mean)], ['Solves', list.length],
      ['TPS', f1(avg(last12)), 'Turns per second, average of your last 12 solves'],
      ['Best TPS', f1(tpsList.length ? Math.max(...tpsList) : null), 'Fastest turning speed over a whole solve'],
      ['Turns', turns12.length ? Math.round(avg(turns12)) : '—', 'Average turns per solve, last 12 solves'],
    ].map(([k, v, tip]) => `<div${tip ? ` title="${tip}"` : ''}><b>${v}</b><span>${k}</span></div>`).join('');
    $('#timesList').innerHTML = list.map((r, i) => ({ r, i })).reverse().slice(0, 300).map(({ r, i }) => `
      <li><button class="tm-open" data-solve="${i}" ${i === store.speed.times.length - 1 ? 'data-key="v"' : ''} aria-label="Solve ${i + 1}: ${fmtRec(r)}. Show details"><span class="idx">${i + 1}</span>
        <span class="tm">${fmtRec(r)}<small>${r.qt} turns · ${f1(tpsOf(r))} TPS</small></span></button>
        <span class="acts"><button data-pen="${i},2" class="${r.p === 2 ? 'on' : ''}" aria-pressed="${r.p === 2}" aria-label="Plus 2 penalty on solve ${i + 1}">+2</button><button data-pen="${i},DNF" class="${r.p === 'DNF' ? 'on' : ''}" aria-pressed="${r.p === 'DNF'}" aria-label="DNF solve ${i + 1}">DNF</button><button data-deltime="${i}" title="Delete" aria-label="Delete solve ${i + 1}">${ICON.x}</button></span></li>`).join('')
      || '<li class="muted" style="display:block">No solves yet. Scramble, solve, and your times land here.</li>';
  }

  const tpsOf = r => r && r.t > 0 && r.qt ? r.qt / (r.t / 1000) : null;
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const PAUSE_MS = 500; // a gap this long between turns counts as looking, not turning

  // Everything we can work out about one solve.
  function solveStats(i) {
    const list = store.speed.times, r = list[i];
    const parts = splitParts(r.sp, r.t);
    const mv = r.mv && r.mv.length ? r.mv : null;
    const out = { r, i, parts, mv, tps: tpsOf(r) };
    if (mv) {
      // Turns and speed per step (a split is the time of the turn that finished that step)
      let prev = 0;
      parts.forEach((p, k) => {
        const upto = k === 3 ? mv.length : mv.filter(x => x[0] <= p.cum).length;
        p.turns = Math.max(0, upto - prev); p.from = prev; prev = Math.max(prev, upto);
        p.tps = p.seg > 0 ? p.turns / (p.seg / 1000) : null;
        p.moves = mv.slice(p.from, p.from + p.turns).map(x => ({ f: x[1], n: x[2] }));
      });
      // Looking vs turning
      let pauseT = 0, pauseN = 0, longest = { ms: 0, at: 0, step: '' }, execT = 0;
      for (let k = 1; k < mv.length; k++) {
        const g = mv[k][0] - mv[k - 1][0];
        if (g > PAUSE_MS) { pauseT += g; pauseN++; } else execT += g;
        if (g > longest.ms) longest = { ms: g, at: mv[k - 1][0], step: parts.find(p => p.cum != null && mv[k][0] <= p.cum)?.name || 'PLL' };
      }
      out.pauseT = pauseT; out.pauseN = pauseN; out.longest = longest;
      out.execTps = execT > 0 ? (mv.length - 1 - pauseN) / (execT / 1000) : null;
      // Fastest stretch: most turns inside any 1 second
      let peak = 0;
      for (let a = 0, b = 0; b < mv.length; b++) { while (mv[b][0] - mv[a][0] > 1000) a++; peak = Math.max(peak, b - a + 1); }
      out.peak = peak;
    }
    // Where it stands
    const v = valOf(r);
    const all = list.map(valOf);
    out.rank = all.filter(x => x < v).length + 1;
    out.of = list.length;
    const earlier = all.slice(0, i).filter(x => x !== Infinity);
    out.pb = v !== Infinity && (!earlier.length || v < Math.min(...earlier));
    const ok = all.filter(x => x !== Infinity);
    out.mean = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
    out.ao5 = avgN(list.slice(0, i + 1), 5); out.ao12 = avgN(list.slice(0, i + 1), 12);
    const others = list.filter((x, k) => k !== i && x.p !== 'DNF' && x.sp && x.t > 0);
    if (others.length) {
      const segs = [0, 0, 0, 0];
      others.forEach(x => splitParts(x.sp, x.t).forEach((p, k) => { segs[k] += p.seg || 0; }));
      out.avg = { segs: segs.map(v => v / others.length), n: others.length };
      out.avg.total = out.avg.segs.reduce((a, b) => a + b, 0);
      let c = 0; out.avg.cum = out.avg.segs.map(v => (c += v));
    }
    const tpsAll = list.map(tpsOf).filter(x => x != null);
    out.tpsMean = tpsAll.length ? tpsAll.reduce((a, b) => a + b, 0) / tpsAll.length : null;
    return out;
  }

  const STEP_VAR = ['--split-1', '--split-2', '--split-3', '--split-4'];
  // Timeline: each turn is a tick, coloured by step, with turning speed drawn underneath.
  function timelineSVG(S) {
    const W = 1000, H = 160, mv = S.mv, A = S.avg;
    const D = Math.max(S.r.t || 1, A ? A.total : 0); // shared time axis, so both fit
    const x = t => (t / D) * W;
    const out = [];
    // Faint bands: where your average solve spends each step. Ticks sit on top of them.
    if (A) {
      let a0 = 0;
      A.segs.forEach((seg, k) => {
        out.push(`<rect x="${x(a0).toFixed(1)}" y="24" width="${Math.max(x(seg) - 2, 0).toFixed(1)}" height="38" class="tl-avg-band" style="fill:var(${STEP_VAR[k]})"><title>Average ${SPLIT_NAMES[k]}: ${fmtMs(seg)}</title></rect>`);
        a0 += seg;
      });
    }
    // This solve (solid) with your average underneath (faded)
    let acc = 0;
    S.parts.forEach((p, k) => {
      const w = x(p.seg || 0);
      out.push(`<rect x="${acc.toFixed(1)}" y="1" width="${Math.max(w - 2, 0).toFixed(1)}" height="8" rx="4" style="fill:var(${STEP_VAR[k]})"><title>This solve ${p.name}: ${fmtMs(p.seg)}</title></rect>`);
      acc += w;
    });
    if (A) {
      let a0 = 0;
      A.segs.forEach((seg, k) => {
        out.push(`<rect x="${x(a0).toFixed(1)}" y="12" width="${Math.max(x(seg) - 2, 0).toFixed(1)}" height="8" rx="4" class="tl-avg-bar" style="fill:var(${STEP_VAR[k]})"><title>Average ${SPLIT_NAMES[k]}: ${fmtMs(seg)}</title></rect>`);
        a0 += seg;
      });
      A.cum.forEach((c, k) => out.push(`<line x1="${x(c).toFixed(1)}" x2="${x(c).toFixed(1)}" y1="12" y2="62" class="tl-avg-mark" style="stroke:var(${STEP_VAR[k]})"/>`));
    }
    const stepOf = t => S.parts.findIndex(p => p.cum != null && t <= p.cum);
    mv.forEach(m => { const k = stepOf(m[0]); out.push(`<line x1="${x(m[0]).toFixed(1)}" x2="${x(m[0]).toFixed(1)}" y1="30" y2="56" style="stroke:var(${STEP_VAR[k < 0 ? 3 : k]})" stroke-width="3" stroke-linecap="round"/>`); });
    // Rolling turns-per-second over 1 s, drawn for the length of this solve
    const T0 = S.r.t || 1, N = 120, pts = [];
    let max = 1;
    for (let k = 0; k <= N; k++) {
      const t = (k / N) * T0;
      const c = mv.filter(m => m[0] > t - 500 && m[0] <= t + 500).length;
      pts.push([x(t), c]); max = Math.max(max, c);
    }
    const y = c => 152 - (c / max) * 72;
    out.push(`<path d="M0,152 ${pts.map(([px, c]) => `L${px.toFixed(1)},${y(c).toFixed(1)}`).join(' ')} L${x(T0).toFixed(1)},152 Z" class="tl-area"/>`);
    out.push(`<path d="${pts.map(([px, c], k) => `${k ? 'L' : 'M'}${px.toFixed(1)},${y(c).toFixed(1)}`).join(' ')}" class="tl-line"/>`);
    out.push(`<line x1="0" x2="${W}" y1="152.5" y2="152.5" class="tl-axis"/>`);
    // Step names placed over this solve's bar
    let l0 = 0;
    const labels = S.parts.map(p => { const left = l0 / D * 100; l0 += p.seg || 0; return (p.seg || 0) / D > 0.07 ? `<span style="left:${left.toFixed(2)}%">${p.name}</span>` : ''; }).join('');
    const delta = A ? valOf(S.r) - A.total : null;
    const legend = A ? `<div class="tl-legend">
        <span><i class="key solid"></i>This solve <b>${fmtMs(S.r.t)}</b></span>
        <span><i class="key faint"></i>Your average <b>${fmtMs(A.total)}</b> <span class="muted">(${A.n} other solve${A.n === 1 ? '' : 's'})</span></span>
        ${delta != null && isFinite(delta) ? `<span class="${delta <= 0 ? 'good' : 'bad'}">${fmtMs(Math.abs(delta))} ${delta <= 0 ? 'faster' : 'slower'}</span>` : ''}
      </div>` : `<div class="tl-legend muted">Do a few more solves to compare this one with your average.</div>`;
    return `${legend}<div class="tl-steps">${labels}</div><svg class="timeline" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Turn timeline compared with your average">${out.join('')}</svg>
      <div class="tl-axis-labels"><span>0</span><span>${fmtMs(D / 2)}</span><span>${fmtMs(D)}</span></div>`;
  }

  let solveOpen = -1, solveReturn = null;
  function openSolve(i) {
    if (solveOpen < 0) solveReturn = document.activeElement;
    solveOpen = i; renderSolve();
    setLayer($('#solveModal'), true);
    $('#solveClose').focus({ preventScroll: true });
  }
  function closeSolve() {
    if (solveOpen < 0) return;
    const idx = solveOpen;
    solveOpen = -1; setLayer($('#solveModal'), false);
    // The list re-renders after +2/DNF/delete, so find the row again rather than trusting the old node.
    const back = (solveReturn && solveReturn !== document.body && document.contains(solveReturn) && solveReturn) || $(`#timesList [data-solve="${idx}"]`) || $('#timesList [data-solve]');
    if (back) back.focus({ preventScroll: true });
  }
  function renderSolve() {
    const list = store.speed.times;
    if (solveOpen < 0 || !list[solveOpen]) { closeSolve(); return; }
    const S = solveStats(solveOpen), r = S.r, i = S.i;
    const f2 = v => v == null ? '—' : v.toFixed(2);
    const diff = (a, b) => a == null || b == null || a === Infinity || b === Infinity ? '—' : (a - b > 0 ? '+' : '−') + fmtMs(Math.abs(a - b));
    const crossCol = S.r.cf != null ? COLORS[ORIENT.homeToColor[S.r.cf]] : null;
    const tile = (v, k, sub) => `<div class="stile"><b>${v}</b><span>${k}</span>${sub ? `<i>${sub}</i>` : ''}</div>`;
    const when = new Date(r.d);
    const fastest = S.mv ? S.parts.filter(p => p.tps != null).sort((a, b) => b.tps - a.tps)[0] : null;
    const slowShare = [...S.parts].sort((a, b) => (b.seg || 0) - (a.seg || 0))[0];
    const insights = [];
    if (S.pb) insights.push('Personal best at the time.');
    if (slowShare && r.t) insights.push(`${slowShare.name} took the most time: ${Math.round(slowShare.seg / r.t * 100)}% of the solve.`);
    if (S.mv && S.pauseT && r.t) insights.push(`${Math.round(S.pauseT / r.t * 100)}% of the time went on pauses longer than ${PAUSE_MS / 1000} s (looking for the next piece or case).`);
    if (fastest) insights.push(`Fastest turning in ${fastest.name} at ${f2(fastest.tps)} TPS.`);
    $('#solveBody').innerHTML = `
      <div class="nhead">
        <div><div class="eyebrow">Solve ${i + 1} of ${list.length} · ${when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div>
          <h3 id="solveTitle" class="solve-time">${fmtRec(r)}${S.pb ? ` <span class="pb">${ICON.star} PB</span>` : ''}</h3></div>
        <div class="solve-nav">
          <button class="btn icon-btn" data-solve-nav="-1" data-key="ArrowLeft" ${i === 0 ? 'disabled' : ''} aria-label="Previous solve">${svgIcon('<path d="m15 18-6-6 6-6"/>')}</button>
          <button class="btn icon-btn" data-solve-nav="1" data-key="ArrowRight" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Next solve">${svgIcon('<path d="m9 18 6-6-6-6"/>')}</button>
          <button class="btn" id="solveClose" data-key="Escape">Close</button>
        </div>
      </div>

      <div class="stiles">
        ${tile(r.qt, 'Turns')}
        ${tile(f2(S.tps), 'TPS', S.tpsMean != null ? `avg ${f2(S.tpsMean)}` : '')}
        ${tile(S.mv ? f2(S.execTps) : '—', 'Turning TPS', 'pauses removed')}
        ${tile(S.mv ? S.peak : '—', 'Peak TPS', 'best 1 s')}
        ${tile(S.mv ? fmtMs(S.pauseT) : '—', 'Paused', S.mv ? `${S.pauseN} pause${S.pauseN === 1 ? '' : 's'}` : '')}
        ${tile(S.mv && S.longest.ms ? fmtMs(S.longest.ms) : '—', 'Longest pause', S.mv && S.longest.ms ? `in ${S.longest.step} @${fmtMs(S.longest.at)}` : '')}
        ${tile(r.insp != null ? fmtMs(r.insp) : '—', 'Inspection', r.ins ? 'WCA timing on' : 'untimed')}
        ${tile(crossCol ? `<span class="swatch" style="background:${crossCol.hex}"></span>${crossCol.name}` : '—', 'Cross colour')}
      </div>

      <h4>Steps</h4>
      <table class="steps">
        <thead><tr><th>Step</th><th>Time</th><th class="bar-col">Share</th><th>Turns</th><th>TPS</th><th>vs avg</th><th>Finished at</th></tr></thead>
        <tbody>${S.parts.map((p, k) => `<tr>
          <td><span class="sdot" style="background:var(${STEP_VAR[k]})"></span>${p.name}</td>
          <td class="n">${fmtMs(p.seg)}</td>
          <td class="bar-col"><div class="sbar"><div style="width:${r.t ? (p.seg / r.t * 100).toFixed(1) : 0}%;background:var(${STEP_VAR[k]})"></div></div><span class="pct">${r.t ? Math.round(p.seg / r.t * 100) : 0}%</span></td>
          <td class="n">${p.turns ?? '—'}</td>
          <td class="n">${p.tps != null ? f2(p.tps) : '—'}</td>
          <td class="n ${S.avg ? (p.seg - S.avg.segs[k] <= 0 ? 'good' : 'bad') : ''}">${S.avg ? diff(p.seg, S.avg.segs[k]) : '—'}</td>
          <td class="n muted">${fmtMs(p.cum)}</td></tr>`).join('')}</tbody>
      </table>

      ${S.mv ? `<h4>Timeline</h4>${timelineSVG(S)}` : `<p class="muted small">Turn-by-turn timing (timeline, pauses, per-step turns) is recorded for solves from now on.</p>`}

      <h4>How it compares</h4>
      <div class="stiles">
        ${tile(`${ordinal(S.rank)}`, 'Rank', `of ${S.of} solves`)}
        ${tile(diff(valOf(r), S.mean), 'vs your mean', fmtMs(S.mean))}
        ${tile(fmtMs(S.ao5), 'ao5 here')}
        ${tile(r.pred ? fmtMs(r.pred) : '—', 'Predicted', r.pred && valOf(r) !== Infinity ? `${valOf(r) <= r.pred ? 'beat it by' : 'missed by'} ${fmtMs(Math.abs(valOf(r) - r.pred))}` : '')}
      </div>
      ${insights.length ? `<ul class="insights">${insights.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}

      <h4>Scramble</h4>
      <div class="scr-row"><code class="scr">${esc(r.scr)}</code><button class="btn" data-copy-scr="${i}" data-key="c">Copy</button></div>
      ${S.mv ? `<h4>Your solution</h4><div class="solution">${S.parts.map((p, k) => `<div><span class="sdot" style="background:var(${STEP_VAR[k]})"></span><b>${p.name}</b> <span class="muted">${p.turns} turns</span><code>${p.moves.length ? esc(C.fmt(C.simplify(p.moves))) : '—'}</code></div>`).join('')}</div>` : ''}

      <div class="solve-actions">
        <button class="btn ${r.p === 2 ? 'on' : ''}" data-pen="${i},2" data-key="2" aria-pressed="${r.p === 2}">+2</button>
        <button class="btn ${r.p === 'DNF' ? 'on' : ''}" data-pen="${i},DNF" data-key="d" aria-pressed="${r.p === 'DNF'}">DNF</button>
        <div class="grow"></div>
        <button class="btn danger" data-deltime="${i}" data-key="Delete">Delete solve</button>
      </div>`;
  }

  function setView(v) {
    if (store.settings.view === 'versus' && v !== 'versus' && VS && VS.phase === 'race') {
      if (SP && SP.phase === 'solve') { vsGiveUp(); toast('You left mid-race, so it counts as a loss'); } else VS = null;
    }
    if (v === 'versus') { VS = null; SP = null; }
    store.settings.view = v; save(); stopTimer();
    $('#editBox').hidden = true;
    if (v === 'speed') newScramble();
    else if (v === 'path' || v === 'versus') render();
    else if (v === 'seq') { if (store.seq.mode === 'recog') { if (!RQ || RQ.phase === 'answered') genRecog(); } else if (!SQ || SQ.phase !== 'scramble') genSeq(); render(); }
    else nextDrill(D && selectedIds().includes(D.c.id) ? findCase(D.c.id) : null);
  }


  // ---------------------------------------------------------------- versus: race computer opponents, Elo rating
  // Every bot is simulated: an average time set by its rating, its own split profile and consistency.
  // The scale is anchored so +400 rating halves the expected time: 1000 ≈ 60 s, 1400 ≈ 30 s, 1800 ≈ 15 s.
  let VS = null;          // null = lobby; { bot, draw, phase: 'race' | 'result', ... }
  let vsQuick = null;     // the quick-match opponent on offer
  const timeForElo = e => 60000 * Math.pow(2, -(e - 1000) / 400);
  const eloForTime = ms => 1000 + 400 * Math.log2(60000 / ms);
  const TIERS = [[0, 'Bronze', '#b0753f'], [900, 'Silver', '#8e98a3'], [1100, 'Gold', '#d29a00'], [1300, 'Platinum', '#22a39a'],
    [1500, 'Diamond', '#3d7cff'], [1700, 'Master', '#9b51e0'], [1900, 'Grandmaster', '#e5484d']];
  const tierOf = r => TIERS.filter(t => r >= t[0]).pop();
  const nextTier = r => TIERS.find(t => t[0] > r);
  // prof = share of the solve spent in Cross, F2L, OLL, PLL. sd = spread (higher = streakier).
  const BOTS = [
    { id: 'pebble', name: 'Pebble', elo: 700, col: 1, style: 'Still learning the layers. Slow, but never panics.', prof: [.15, .55, .13, .17], sd: .14 },
    { id: 'tumble', name: 'Tumble', elo: 850, col: 4, style: 'Rushes the cross, then gets lost in F2L.', prof: [.09, .60, .13, .18], sd: .18 },
    { id: 'ratchet', name: 'Ratchet', elo: 1000, col: 5, style: 'Even all round. A one-minute solver.', prof: [.12, .54, .15, .19], sd: .11 },
    { id: 'gizmo', name: 'Gizmo', elo: 1150, col: 1, style: 'Fast hands, long pauses between pairs.', prof: [.11, .58, .13, .18], sd: .15 },
    { id: 'vertex', name: 'Vertex', elo: 1300, col: 0, style: 'Strong last layer. Knows full PLL.', prof: [.13, .58, .14, .15], sd: .10 },
    { id: 'torque', name: 'Torque', elo: 1450, col: 3, style: 'Very consistent. Rarely has a bad one.', prof: [.12, .56, .15, .17], sd: .06 },
    { id: 'cipher', name: 'Cipher', elo: 1600, col: 3, style: 'F2L machine with smooth look-ahead.', prof: [.13, .50, .17, .20], sd: .09 },
    { id: 'quasar', name: 'Quasar', elo: 1800, col: 5, style: 'Streaky: brilliant or awful.', prof: [.12, .53, .16, .19], sd: .19 },
    { id: 'zenith', name: 'Zenith', elo: 2000, col: 4, style: 'Full OLL, full PLL, no wasted turns.', prof: [.12, .52, .17, .19], sd: .08 },
    { id: 'paradox', name: 'Paradox', elo: 2200, col: 0, style: 'The final boss. Sub-8 average.', prof: [.11, .53, .17, .19], sd: .07 },
  ];
  const QUICK_A = ['Swift', 'Silent', 'Lucky', 'Clever', 'Brisk', 'Nimble', 'Steady', 'Bold', 'Rapid', 'Sly'];
  const QUICK_B = ['Falcon', 'Otter', 'Comet', 'Lynx', 'Robin', 'Badger', 'Pulsar', 'Gecko', 'Heron', 'Fox'];
  const QUICK_STYLE = ['Balanced, a lot like you.', 'Quick cross, slower last layer.', 'Smooth F2L, hesitant PLL.', 'Fast but inconsistent.', 'Careful and consistent.'];
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const pick = a => a[Math.floor(Math.random() * a.length)];

  function vsSeed() {
    const ok = store.speed.times.filter(r => r.p !== 'DNF').slice(-12).map(valOf);
    if (ok.length < 3) return 1000;
    const mean = ok.reduce((a, b) => a + b, 0) / ok.length;
    return Math.round(Math.max(400, Math.min(2600, eloForTime(mean))));
  }
  const vsRating = () => store.versus.rating != null ? store.versus.rating : vsSeed();
  const vsK = () => store.versus.games.length < 10 ? 40 : 20; // moves fast while it's still finding your level
  const vsProvisional = () => store.versus.games.length < 10;
  const expected = (r, b) => 1 / (1 + Math.pow(10, (b - r) / 400));
  function newQuick() {
    const r = vsRating();
    vsQuick = { id: 'quick', name: pick(QUICK_A) + ' ' + pick(QUICK_B), elo: Math.round(r + (Math.random() * 240 - 120)), col: pick([0, 1, 3, 4, 5]),
      style: pick(QUICK_STYLE), prof: [.12, .55, .15, .18].map(x => x * (1 + gauss() * .08)), sd: .08 + Math.random() * .08, quick: true };
  }
  // One simulated solve for a bot
  function drawBot(bot) {
    const t = Math.round(timeForElo(bot.elo) * Math.exp(gauss() * bot.sd));
    const shares = bot.prof.map(x => Math.max(.03, x * (1 + gauss() * .15)));
    const sum = shares.reduce((a, b) => a + b, 0);
    let c = 0; const cum = shares.map(x => Math.round((c += x / sum) * t)); cum[3] = t;
    return { t, cum };
  }
  function vsStart(bot) {
    const R = vsRating(), E = expected(R, bot.elo), K = vsK();
    VS = { bot, draw: drawBot(bot), phase: 'race', E, K, before: R, botDone: false };
    makeScramble(); render();
    $('#spStage')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function vsRecord(you, rec) {
    const v = store.versus, b = VS.draw.t;
    const S = you < b ? 1 : you > b ? 0 : 0.5;
    const before = vsRating();
    const delta = Math.round(VS.K * (S - VS.E));
    const after = before + delta;
    v.rating = after; v.peak = Math.max(v.peak || after, after);
    v.games.push({ d: Date.now(), bot: { id: VS.bot.id, name: VS.bot.name, elo: VS.bot.elo }, you: you === Infinity ? null : you, gu: !rec || undefined, bt: b, s: S, delta, r: after,
      sp: rec ? rec.sp : null, bsp: VS.draw.cum.slice(0, 3) });
    if (v.games.length > 500) v.games.shift();
    save();
    VS.endPos = rec ? 4 : youPos();
    stopTimer(); SP = null;
    VS.phase = 'result'; VS.res = { S, delta, before, after, you, b, rec };
    const t0 = tierOf(before), t1 = tierOf(after);
    if (t1[0] > t0[0]) toast(`Promoted to ${t1[1]}!`, 4000); else if (t1[0] < t0[0]) toast(`Dropped to ${t1[1]}`, 4000);
    announce(`${S === 1 ? 'You win' : S === 0 ? 'You lost' : 'Draw'}. Rating ${after}, ${delta >= 0 ? 'up' : 'down'} ${Math.abs(delta)}.`);
    newQuick(); render();
  }
  function vsFinish(rec) { vsRecord(valOf(rec), rec); }
  function vsGiveUp() { if (VS && VS.phase === 'race') vsRecord(Infinity, null); }

  // Bot progress in "step space": 0..4 (Cross, F2L, OLL, PLL)
  function botPos(el) {
    const c = VS.draw.cum;
    for (let k = 0; k < 4; k++) if (el < c[k]) { const a = k ? c[k - 1] : 0; return k + (el - a) / (c[k] - a); }
    return 4;
  }
  function youPos() {
    if (!SP || SP.phase !== 'solve') return 0;
    const sp = SP.splits;
    return sp.oll != null ? 3 : sp.f2l != null ? 2 : sp.cross != null ? 1 : 0;
  }
  function vsTick() {
    if (!VS || VS.phase !== 'race') return;
    const fill = $('#vsBotFill'), tEl = $('#vsBotT');
    if (!fill) return;
    const el = SP && SP.phase === 'solve' ? now() - SP.t0 : 0;
    fill.style.transform = `scaleX(${botPos(el) / 4})`;
    if (el >= VS.draw.t) {
      tEl.innerHTML = `${fmtMs(VS.draw.t)} ${ICON.check}`;
      if (!VS.botDone) { VS.botDone = true; $('#vsBotLane').classList.add('done'); toast(`${VS.bot.name} finished in ${fmtMs(VS.draw.t)}. Keep going!`, 3000); announce(`${VS.bot.name} finished in ${fmtMs(VS.draw.t)} seconds.`); }
    } else tEl.textContent = el ? fmtMs(el) : '—';
  }

  // ---- drawing
  function botAvatar(bot, size) {
    let h = 0; for (const ch of bot.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const cells = Array.from({ length: 9 }, (_, k) => k === 4 || (h >> k) & 1);
    return `<span class="bot-av ${size || ''}" style="--c:${COLORS[bot.col].hex}" aria-hidden="true">${cells.map(on => `<i class="${on ? 'on' : ''}"></i>`).join('')}</span>`;
  }
  const tierPill = r => { const t = tierOf(r); return `<span class="tier" style="--t:${t[2]}">${t[1]}</span>`; };
  const ratingTxt = () => `${vsRating()}${vsProvisional() ? '<span class="prov" title="Provisional: settles after 10 races">?</span>' : ''}`;
  const avgTxt = bot => { const s = timeForElo(bot.elo) / 1000; return s >= 60 ? `~${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `~${s < 10 ? s.toFixed(1) : Math.round(s)} s`; };
  function stakes(bot) {
    const R = vsRating(), E = expected(R, bot.elo), K = vsK();
    return { E, win: Math.round(K * (1 - E)), loss: Math.round(K * E) };
  }
  function recordVs(id) {
    const g = store.versus.games.filter(x => x.bot.id === id);
    return { w: g.filter(x => x.s === 1).length, l: g.filter(x => x.s === 0).length };
  }

  function renderVersus() {
    const lobby = !VS, race = VS && VS.phase === 'race';
    $('#vsLobby').hidden = !lobby; $('#vsTop').hidden = lobby;
    $('.sp-top').hidden = !race; $('#spControls').hidden = !race; $('#btnNewScramble').hidden = true; $('#spResult').hidden = true;
    renderVsPane();
    if (lobby) { renderLobby(); return; }
    renderVsTop();
    if (race) renderSpeed();
  }

  function renderLobby() {
    if (!vsQuick) newQuick();
    const R = vsRating(), q = vsQuick, st = stakes(q);
    const near = BOTS.reduce((a, b) => Math.abs(b.elo - R) < Math.abs(a.elo - R) ? b : a);
    const games = store.versus.games.length;
    $('#vsLobby').innerHTML = `
      <div class="vs-hero">
        <div class="eyebrow">Versus · computer opponents</div>
        <h2>Race the computer</h2>
        <p>You and a bot get the same scramble. Your first turn starts both clocks. Beat it to climb the rating ladder, lose and you drop. ${games ? '' : `Your starting rating of <b>${R}</b> is ${store.speed.times.length >= 3 ? 'estimated from your speed solves' : 'a default until you race'}.`}</p>
      </div>
      <div class="vs-quick card">
        <div class="vs-q-top">
          ${botAvatar(q, 'lg')}
          <div class="vs-q-id"><div class="eyebrow">Quick match</div><div class="vs-q-name">${esc(q.name)}</div>
            <div class="vs-q-meta">${q.elo} ${tierPill(q.elo)} <span class="muted">· averages ${avgTxt(q)} · ${esc(q.style)}</span></div></div>
        </div>
        ${chanceBar(st)}
        <div class="vs-q-actions"><button class="btn primary" data-vs-start="quick" data-key="r">Race ${esc(q.name.split(' ')[1])}</button><button class="btn" data-vs-shuffle data-key="b">Different opponent</button></div>
      </div>
      <h4 class="vs-h4">Ladder</h4>
      <div class="vs-ladder">${BOTS.map(b => {
        const s2 = stakes(b), rec = recordVs(b.id);
        return `<div class="bot-card ${b === near ? 'near' : ''}">
          <div class="bot-top">${botAvatar(b)}<div><div class="bot-name">${esc(b.name)}${rec.w ? ` <span class="beaten" title="Beaten">${ICON.check}</span>` : ''}</div><div class="bot-meta">${b.elo} ${tierPill(b.elo)}</div></div>
            ${b === near ? '<span class="near-tag">Your level</span>' : ''}</div>
          <p class="bot-style">${esc(b.style)}</p>
          <div class="bot-stats"><span><b>${avgTxt(b)}</b>average</span><span><b>${Math.round(s2.E * 100)}%</b>win chance</span><span><b>${rec.w}–${rec.l}</b>your record</span></div>
          <button class="btn ${b === near ? 'primary' : ''}" data-vs-start="${b.id}">Challenge <span class="muted-in">+${s2.win} / −${s2.loss}</span></button>
        </div>`; }).join('')}</div>
      <p class="muted small vs-note">Bots are simulated: each has an average time set by its rating, its own split profile and consistency, so every race is different. Your rating moves by the Elo formula: beat a stronger bot for a big gain, lose to a weaker one for a big drop. +400 rating ≈ twice as fast.</p>`;
  }
  function chanceBar(st) {
    return `<div class="chance"><div class="chance-row"><span>Win chance <b>${Math.round(st.E * 100)}%</b></span><span><span class="good">+${st.win}</span> win · <span class="bad">−${st.loss}</span> loss</span></div>
      <div class="chance-bar"><div style="transform:scaleX(${st.E.toFixed(3)})"></div></div></div>`;
  }

  function lanesHTML(final) {
    const b = VS.bot, yp = final ? VS.endPos : youPos();
    const youDone = final && VS.res.you !== Infinity;
    const steps = `<div class="lane-steps"><span>Cross</span><span>F2L</span><span>OLL</span><span>PLL</span></div>`;
    return `<div class="lanes">
      <div class="lane you ${youDone ? 'done' : ''}"><span class="lane-name">You</span><div class="track"><div class="fill" style="transform:scaleX(${yp / 4})"></div></div><span class="lane-t">${final ? (VS.res.you === Infinity ? (VS.res.rec ? 'DNF' : 'Gave up') : fmtMs(VS.res.you)) : (SP && SP.phase === 'solve' ? ['Cross…', 'F2L…', 'OLL…', 'PLL…'][youPos()] : 'Ready')}</span></div>
      <div class="lane bot ${final || VS.botDone ? 'done' : ''}" id="vsBotLane"><span class="lane-name">${esc(b.name)}</span><div class="track"><div class="fill" id="vsBotFill" style="transform:scaleX(${final ? 1 : 0})"></div></div><span class="lane-t" id="vsBotT">${final ? fmtMs(VS.draw.t) : '—'}</span></div>
      ${steps}</div>`;
  }

  function renderVsTop() {
    const b = VS.bot, el = $('#vsTop');
    if (VS.phase === 'race') {
      const started = SP && SP.phase === 'solve';
      // Same race: update in place so the progress bar animates instead of being rebuilt
      if (VS.headFor === VS.draw && el.querySelector('.vs-head')) {
        el.querySelector('.lane.you .fill').style.transform = `scaleX(${youPos() / 4})`;
        el.querySelector('.lane.you .lane-t').textContent = started ? ['Cross…', 'F2L…', 'OLL…', 'PLL…'][youPos()] : 'Ready';
        el.querySelector('.vs-head-actions .small').textContent = started ? 'Race on. Solve it!' : `Scramble your cube. ${b.name} starts the moment you make your first turn.`;
        const q = el.querySelector('[data-vs-quit]'); q.textContent = started ? 'Give up' : 'Leave match'; q.classList.toggle('danger', started);
        vsTick(); return;
      }
      VS.headFor = VS.draw;
      el.innerHTML = `<div class="vs-head card">
        <div class="vs-faceoff">
          <div class="vs-side"><span class="you-av" aria-hidden="true">You</span><div><b>You</b><div class="muted small">${ratingTxt()} ${tierPill(vsRating())}</div></div></div>
          <div class="vs-mid"><span class="vs-badge">VS</span><div class="small muted">${Math.round(VS.E * 100)}% to win · <span class="good">+${Math.round(VS.K * (1 - VS.E))}</span> / <span class="bad">−${Math.round(VS.K * VS.E)}</span></div></div>
          <div class="vs-side right"><div><b>${esc(b.name)}</b><div class="muted small">${b.elo} ${tierPill(b.elo)}</div></div>${botAvatar(b)}</div>
        </div>
        ${lanesHTML(false)}
        <div class="vs-head-actions"><span class="muted small">${started ? 'Race on. Solve it!' : `Scramble your cube. ${esc(b.name)} starts the moment you make your first turn.`}</span>
          <button class="btn ${started ? 'danger' : ''}" data-vs-quit data-key="q">${started ? 'Give up' : 'Leave match'}</button></div>
      </div>`;
      vsTick();
      return;
    }
    const r = VS.res, win = r.S === 1, draw = r.S === 0.5;
    const margin = r.you === Infinity ? null : Math.abs(r.you - r.b);
    const ySp = r.rec ? splitParts(r.rec.sp, r.rec.t) : null;
    const bc = VS.draw.cum, bSeg = bc.map((c, k) => c - (k ? bc[k - 1] : 0));
    const t1 = tierOf(r.after), nt = nextTier(r.after);
    el.innerHTML = `<div class="vs-result card ${win ? 'win' : draw ? 'draw' : 'loss'}">
      <div class="vs-res-head">
        <div><div class="eyebrow">vs ${esc(b.name)} · ${b.elo}</div><h2>${win ? 'You win!' : draw ? 'Dead heat' : r.you === Infinity && !r.rec ? 'You gave up' : 'You lost'}</h2>
          <div class="muted">${margin != null ? `${win ? 'Ahead' : draw ? 'Exactly level' : 'Behind'} by ${fmtMs(margin)}` : r.rec ? 'Inspection over 17 s is a DNF' : 'A forfeit counts as a loss'}</div></div>
        <div class="vs-delta ${r.delta >= 0 ? 'up' : 'down'}"><span class="rating-count" data-from="${r.before}" data-to="${r.after}">${r.after}</span><b>${r.delta >= 0 ? '+' : '−'}${Math.abs(r.delta)}</b></div>
      </div>
      ${lanesHTML(true)}
      ${ySp ? `<table class="steps vs-steps"><thead><tr><th>Step</th><th>You</th><th>${esc(b.name)}</th><th>Diff</th></tr></thead><tbody>
        ${ySp.map((p, k) => { const d = p.seg - bSeg[k]; return `<tr><td><span class="sdot" style="background:var(${STEP_VAR[k]})"></span>${p.name}</td><td class="n">${fmtMs(p.seg)}</td><td class="n">${fmtMs(bSeg[k])}</td><td class="n ${d <= 0 ? 'good' : 'bad'}">${d <= 0 ? '−' : '+'}${fmtMs(Math.abs(d))}</td></tr>`; }).join('')}
      </tbody></table>` : ''}
      <div class="vs-res-foot"><span class="muted small">${tierPill(r.after)} ${nt ? `${nt[0] - r.after} to ${nt[1]}` : 'Top tier'}</span>
        <div class="grow"></div>
        <button class="btn" data-vs-lobby data-key="q">Lobby</button>
        <button class="btn" data-vs-start="quick" data-key="b">New opponent</button>
        <button class="btn primary" data-vs-rematch data-key="r">Rematch</button></div>
    </div>`;
    const cnt = el.querySelector('.rating-count');
    if (cnt && !matchMedia('(prefers-reduced-motion: reduce)').matches && !VS.counted) {
      VS.counted = true;
      const a = +cnt.dataset.from, z = +cnt.dataset.to, t0 = now();
      const step = () => { const k = Math.min(1, (now() - t0) / 700), e = 1 - Math.pow(1 - k, 3); cnt.textContent = Math.round(a + (z - a) * e); if (k < 1) requestAnimationFrame(step); };
      cnt.textContent = a; requestAnimationFrame(step);
    }
  }

  function renderVsPane() {
    const v = store.versus, g = v.games, R = vsRating(), t = tierOf(R), nt = nextTier(R);
    const w = g.filter(x => x.s === 1).length, l = g.filter(x => x.s === 0).length;
    let streak = 0; for (let k = g.length - 1; k >= 0 && g[k].s === 1; k--) streak++;
    const prog = nt ? (R - t[0]) / (nt[0] - t[0]) : 1;
    $('#vsPane').innerHTML = `
      <div class="rating-card card">
        <div class="eyebrow">Your rating</div>
        <div class="rating-big">${ratingTxt()}</div>
        <div>${tierPill(R)} <span class="muted small">${nt ? `${nt[0] - R} to ${nt[1]}` : 'Top tier'}</span></div>
        <div class="tier-bar"><div style="transform:scaleX(${Math.max(0, Math.min(1, prog)).toFixed(3)});background:${t[2]}"></div></div>
        <div class="rating-stats"><span><b>${w}–${l}</b>record</span><span><b>${g.length ? Math.round(w / g.length * 100) + '%' : '—'}</b>win rate</span><span><b>${v.peak || '—'}</b>peak</span><span><b>${streak}</b>streak</span></div>
        ${g.length >= 2 ? ratingSpark(g) : ''}
      </div>
      <div class="times-head"><b>Races</b>${g.length ? '<button data-vs-reset>reset rating</button>' : ''}</div>
      <ol class="vs-history">${g.slice().reverse().slice(0, 100).map(x => `<li>
        <span class="wl ${x.s === 1 ? 'w' : x.s === 0 ? 'l' : 'd'}">${x.s === 1 ? 'W' : x.s === 0 ? 'L' : 'D'}</span>
        <span class="vh-main"><b>${esc(x.bot.name)}</b> <span class="muted">${x.bot.elo}</span><small>${x.you == null ? (x.gu ? 'Gave up' : 'DNF') : fmtMs(x.you)} vs ${fmtMs(x.bt)}</small></span>
        <span class="vh-d ${x.delta >= 0 ? 'good' : 'bad'}">${x.delta >= 0 ? '+' : '−'}${Math.abs(x.delta)}</span></li>`).join('')
        || '<li class="muted vh-empty">No races yet. Pick an opponent to start.</li>'}</ol>`;
  }
  function ratingSpark(g) {
    const pts = g.slice(-50).map(x => x.r), first = g.length > 50 ? g[g.length - 51].r : (g[0].r - g[0].delta);
    pts.unshift(first);
    const lo = Math.min(...pts), hi = Math.max(...pts), span = Math.max(hi - lo, 20);
    const W = 300, H = 56, xs = k => k / (pts.length - 1) * W, ys = r => H - 4 - (r - lo) / span * (H - 8);
    const d = pts.map((r, k) => `${k ? 'L' : 'M'}${xs(k).toFixed(1)},${ys(r).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Rating over your last ${pts.length - 1} races"><path d="${d} L${W},${H} L0,${H} Z" class="spark-area"/><path d="${d}" class="spark-line"/></svg>
      <div class="spark-lbl"><span>${lo}</span><span>last ${pts.length - 1} races</span><span>${hi}</span></div>`;
  }


  // ---------------------------------------------------------------- sequences: full solves that land on picked cases
  // Each round is a full scramble built backwards from a plan: cross (an optimal cross solution),
  // four F2L pairs, then the picked OLL and PLL. Follow the guide and you land on those cases;
  // solve your own way and every step is still timed and the cases that come up are recognised.
  let SQ = null, lastSeq = null;
  const SQ_KEYS = ['cross', 'f2l', 'oll', 'pll'];
  const SQ_NAME = { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL' };
  const SQ_SET = { f2l: 'F2L', oll: 'OLL', pll: 'PLL' };
  const DFACE = 3; // cross on the bottom
  const sqCases = k => window.ALG_SETS[SQ_SET[k]].cases;
  const algMoves = new Map();
  const movesOf = c => { const a = algOf(c); if (!algMoves.has(a)) algMoves.set(a, C.compile(a).moves); return algMoves.get(a); };
  const solvedUpToAuf = st => C.isSolved(st) || AUF_STATES.some(x => C.sameState(x, st));
  const withU = (st, a) => a ? C.applyMoves(st, [{ f: 0, n: a }]) : st;
  const Y_FACE = { 0: 0, 3: 3, 2: 1, 1: 5, 5: 4, 4: 2 };          // F→R→B→L: front-right slot → back-right → …
  const toSlot = (mv, k) => mv.map(m => { let f = m.f; for (let i = 0; i < k; i++) f = Y_FACE[f]; return { f, n: m.n }; });
  const randU = () => { const a = Math.floor(Math.random() * 4); return a ? [{ f: 0, n: a }] : []; };
  function identifyOLL(st) {
    for (let a = 0; a < 4; a++) if (ollDone(withU(st, a), DFACE)) return 'skip';
    for (const c of sqCases('oll')) for (let a = 0; a < 4; a++) if (ollDone(C.applyMoves(withU(st, a), movesOf(c)), DFACE)) return c.id;
    return null;
  }
  function identifyPLL(st) {
    if (solvedUpToAuf(st)) return 'skip';
    for (const c of sqCases('pll')) for (let a = 0; a < 4; a++) if (solvedUpToAuf(C.applyMoves(withU(st, a), movesOf(c)))) return c.id;
    return null;
  }
  const caseName = id => id === 'skip' ? 'Skip' : id ? (findCase(id) || {}).name || id : '—';

  function seqStats() {
    const m = {};
    for (const h of store.seq.hist) for (const st of h.steps) {
      if (!st.actual || st.actual === 'skip' || st.end == null) continue;
      const e = m[st.actual] || (m[st.actual] = { id: st.actual, k: st.key, n: 0, sum: 0, rec: 0 });
      e.n++; e.sum += st.end - st.start; e.rec += st.recog || 0;
    }
    Object.values(m).forEach(e => { e.avg = e.sum / e.n; e.recAvg = e.rec / e.n; });
    return m;
  }
  function pickSeqCase(k, avoid) {
    const all = sqCases(k).map(c => c.id);
    const pool = (store.seq.pool[k] || []).length ? store.seq.pool[k] : all;
    const ids = pool.length > 1 && avoid ? pool.filter(id => id !== avoid) : pool;
    if (store.seq.weak && k !== 'f2l') {
      const S = seqStats(), avgs = ids.map(id => S[id] && S[id].avg).filter(Boolean).sort((a, b) => a - b);
      const med = avgs.length ? avgs[avgs.length >> 1] : 1;
      const w = ids.map(id => S[id] ? Math.pow(S[id].avg / med, 2) : 2);   // slow and unseen cases come up more
      let r = Math.random() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return findCase(ids[i]); }
    }
    return findCase(ids[Math.floor(Math.random() * ids.length)]);
  }
  // Move any U turns at the end of a step into the start of the next, so each step ends exactly
  // when it is solved (a trailing U would otherwise count towards the next step).
  function carryU(a, b) { const x = a.slice(), out = []; while (x.length && x[x.length - 1].f === 0) out.unshift(x.pop()); return [C.simplify(x), C.simplify(out.concat(b))]; }
  function genSeq(same) {
    const keep = same && lastSeq;
    const oll = keep ? findCase(lastSeq.plan[0]) : pickSeqCase('oll', lastSeq && lastSeq.plan[0]);
    const pll = keep ? findCase(lastSeq.plan[1]) : pickSeqCase('pll', lastSeq && lastSeq.plan[1]);
    const slots = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    const pairs = slots.map(k => ({ slot: k, c: pickSeqCase('f2l') }));
    let f2l = []; pairs.forEach(p => { f2l.push(...randU(), ...toSlot(movesOf(p.c), p.slot)); });
    let ollM = randU().concat(movesOf(oll)), pllM = randU().concat(movesOf(pll));
    [f2l, ollM] = carryU(f2l, ollM);
    [ollM, pllM] = carryU(ollM, pllM);
    pllM = carryU(pllM, [])[0];                                     // the final AUF isn't needed
    const rest = f2l.concat(ollM, pllM);
    // An optimal cross: random short sequences until one is the shortest cross for its scramble
    let cross = null;
    for (let tries = 0; tries < 150; tries++) {
      const len = 5 + Math.floor(Math.random() * 3), X = [];
      while (X.length < len) {
        const f = Math.floor(Math.random() * 6), p = X[X.length - 1];
        if (p && (p.f === f || (C.OPP[p.f] === f && f < p.f))) continue;
        X.push({ f, n: 1 + Math.floor(Math.random() * 3) });
      }
      const st = C.applyMoves(SOLVED, C.invert(X.concat(rest)));
      if (crossLen(st, DFACE) === X.length) { cross = X; break; }
      if (!cross || tries === 149) cross = X;
    }
    const target = C.applyMoves(SOLVED, C.invert(cross.concat(rest)));
    let setup;
    try { setup = window.Solver.scrambleFor(target, { maxLen: 21, ms: 250 }); }
    catch (e) { setup = C.simplify(C.invert(cross.concat(rest))); }
    const guide = { cross, f2l, oll: ollM, pll: pllM };
    // Where each pair finishes in the F2L guide, for one row per pair
    const SLOTS = [[2, 1, 'front-right'], [1, 5, 'back-right'], [5, 4, 'back-left'], [4, 2, 'front-left']];
    const slotOK = (st, a, b) => EDGES.concat(CORNERS).filter(cb => { const fs = cb.stickers.map(faceOf); return fs.includes(DFACE) && fs.includes(a) && fs.includes(b); }).every(cb => pieceSolved(st, cb));
    // A pair counts as done at the last point it becomes solved (an insert can pass through solved slots)
    let st2 = C.applyMoves(target, cross), have = SLOTS.map(([a, b]) => slotOK(st2, a, b));
    const fixAt = have.map(() => 0), FG = C.groups(f2l);
    FG.forEach((g, gi) => {
      st2 = C.applyMoves(st2, g);
      const now2 = SLOTS.map(([a, b]) => slotOK(st2, a, b));
      now2.forEach((v, i) => { if (v && !have[i]) fixAt[i] = gi + 1; });
      have = now2;
    });
    const rows = []; let from = 0;
    [...new Set(fixAt.filter(Boolean))].sort((x, y) => x - y).forEach(to => {
      const done = SLOTS.filter((_, i) => fixAt[i] === to);
      rows.push({ from, to, name: done.map(x => x[2]).join(' + '), n: done.length }); from = to;
    });
    if (from < FG.length) rows.push({ from, to: FG.length, name: 'finish', n: 0 });
    SQ = { plan: [oll, pll], pairs, setup, groups: C.groups(setup), target, phase: 'scramble', qt: 0, cur: 0,
      rows,
      steps: SQ_KEYS.map(k => ({ key: k, planned: k === 'oll' ? oll.id : k === 'pll' ? pll.id : null, guide: guide[k], actual: null, start: null, first: null, end: null, turns: 0, recog: 0, mv: [] })) };
    stopTimer();
    if (T.known && C.sameState(T.state, SQ.target)) seqReady();
  }
  function seqReady() { SQ.phase = 'ready'; SQ.readyAt = now(); }
  function identifyCurrent(st) {
    const s = SQ.steps[SQ.cur];
    if (!s || s.actual) return;
    if (s.key === 'oll') s.actual = identifyOLL(st);
    if (s.key === 'pll') s.actual = identifyPLL(st);
  }
  const stepDone = (k, st) => k === 'cross' ? crossDone(st, DFACE) : k === 'f2l' ? f2lDone(st, DFACE) : k === 'oll' ? ollDone(st, DFACE) : solvedUpToAuf(st);
  function seqMove(m) {
    if (!SQ) return;
    if (SQ.phase === 'scramble') { if (C.sameState(T.state, SQ.target)) seqReady(); render(); return; }
    if (SQ.phase === 'ready') { SQ.phase = 'solve'; SQ.t0 = now(); SQ.steps[0].start = SQ.t0; SQ.steps[0].recog = SQ.t0 - SQ.readyAt; startTimer(); }
    if (SQ.phase !== 'solve') return;
    const t = now(), st = T.state;
    SQ.qt++;
    let s = SQ.steps[SQ.cur];
    if (s.first == null) { s.first = t; if (SQ.cur) s.recog = t - s.start; }
    s.turns++; s.mv.push(m);
    while (s && stepDone(s.key, st)) {                              // one turn can finish several steps (skips)
      s.end = t;
      SQ.cur++;
      s = SQ.steps[SQ.cur];
      if (s) { s.start = t; identifyCurrent(st); if (stepDone(s.key, st)) { s.first = t; if (s.key === 'oll' || s.key === 'pll') s.actual = 'skip'; } }
    }
    if (SQ.cur >= SQ.steps.length) { seqFinish(); return; }
    render();
  }
  function seqFinishAll() { const t = now(); SQ.steps.forEach(s => { if (s.end == null) { s.start = s.start ?? t; s.first = s.first ?? t; s.end = t; } }); seqFinish(true); }
  function seqFinish(viaSync) {
    stopTimer();
    const last = SQ.steps[SQ.steps.length - 1].end;
    if (SQ.steps[0].end === last) SQ.steps.forEach(s => { if (s.actual === 'skip') s.actual = null; });   // solved without going through CFOP
    const rec = { d: Date.now(), plan: SQ.plan.map(c => c.id), guide: !!store.seq.guide, t: Math.round(SQ.steps[SQ.steps.length - 1].end - SQ.t0), qt: SQ.qt, sync: viaSync || undefined,
      steps: SQ.steps.map(s => ({ key: s.key, planned: s.planned, actual: s.actual, start: Math.round(s.start - SQ.t0), first: Math.round((s.first ?? s.end) - SQ.t0), end: Math.round(s.end - SQ.t0), turns: s.turns, recog: Math.round(s.recog || 0) })) };
    store.seq.hist.push(rec);
    if (store.seq.hist.length > 500) store.seq.hist.shift();
    save();
    lastSeq = rec;
    announce(`Solve done in ${fmtMs(rec.t)} seconds. New scramble ready.`);
    genSeq();
    render();
  }
  function seqTick() {
    const el = $('#sqTimer');
    if (!el || !SQ || SQ.phase !== 'solve') return;
    const t = now();
    el.textContent = fmtMs(t - SQ.t0);
    const s = SQ.steps[SQ.cur], box = document.querySelector(`.sq-step[data-i="${SQ.cur}"] b`);
    if (s && box) box.textContent = fmtMs(t - s.start);
  }

  // ---- drawing
  const sqThumb = (id, cls) => { const c = findCase(id); return c ? caseSVG(c, caseState(algOf(c)), cls || 'thumb') : ''; };
  // Guide chips for a step: which planned moves are done, given the turns made in this step so far
  function guideHTML(s) {
    if (!s.guide.length) return `<div class="muted small">Already solved.</div>`;
    const plan = C.simplify(C.invert(s.mv).concat(s.guide)), G = C.groups(s.guide);
    const p = matchGroups(plan, G);
    if (p.off) return `<div class="callout" style="margin-top:8px">Off the guide. No problem, finish ${SQ_NAME[s.key] === 'F2L' ? 'F2L' : 'the ' + SQ_NAME[s.key].toLowerCase()} your own way. ${s.key === 'cross' || s.key === 'f2l' ? 'Your OLL and PLL may differ from the plan; they are recognised either way.' : ''}</div>`;
    const chip = gi => G[gi].map(m => `<span class="mv ${gi < p.done ? 'done' : gi === p.done ? 'current' + (p.partial ? ' partial' : '') : ''}">${C.fmt([m])}</span>`).join('');
    const range = (a, b) => Array.from({ length: b - a }, (_, i) => chip(a + i)).join('');
    if (s.key === 'f2l' && SQ.rows.length) return SQ.rows.map((r, i) => { const k = SQ.rows.slice(0, i).reduce((a, x) => a + x.n, 0); return `<div class="guide-row ${p.done >= r.to ? 'done' : p.done >= r.from ? 'now' : ''}"><span>${r.n > 1 ? `Pairs ${k + 1}–${k + r.n}` : r.n ? `Pair ${k + 1}` : 'Then'} <i>${r.name}</i></span><div class="moves scramble guide">${range(r.from, r.to)}</div></div>`; }).join('');
    return `<div class="moves scramble guide">${range(0, G.length)}</div>`;
  }
  function renderSeq() {
    const rec = store.seq.mode === 'recog';
    $('#seqMode').innerHTML = [['solve', 'Full solve'], ['recog', 'Recognition']].map(([k, l]) => `<button data-sq-mode="${k}" class="${(rec ? 'recog' : 'solve') === k ? 'on' : ''}" aria-pressed="${(rec ? 'recog' : 'solve') === k}">${l}</button>`).join('');
    document.querySelectorAll('#seq .sq-solve').forEach(el => { el.hidden = rec; });
    $('#recog').hidden = !rec;
    if (rec) { renderRecog(); return; }
    if (!SQ) genSeq();
    renderSeqPane();
    const guide = store.seq.guide, show = store.seq.show;
    const solving = SQ.phase === 'solve';
    $('#seqHead').innerHTML = `<div class="eyebrow">Sequences · full solve${guide ? ' · guided' : ''}</div>
      <div class="chain">${SQ.steps.map((st, i) => {
        const state = st.end != null && solving ? 'done' : solving && i === SQ.cur ? 'now' : '';
        const isCase = st.key === 'oll' || st.key === 'pll';
        const reached = solving && i <= SQ.cur;
        const id = reached && st.actual ? st.actual : (guide ? st.planned : null);
        const visible = isCase && id && (reached ? (st.end != null || show || !guide ? true : show) : guide && show);
        const label = !isCase ? (st.key === 'cross' ? (guide ? `${st.guide.length} moves` : 'Bottom') : (guide ? '4 pairs' : '4 pairs')) : visible ? caseName(id) : (guide ? 'Hidden' : 'Comes up next');
        const pic = !isCase ? `<span class="chain-num" style="background:var(${STEP_VAR[i]})">${i + 1}</span>` : visible ? (id === 'skip' ? '<span class="skip">Skip</span>' : sqThumb(id)) : '<span class="mystery">?</span>';
        const off = isCase && reached && st.actual && st.planned && st.actual !== st.planned && guide;
        return `${i ? '<span class="chain-arrow" aria-hidden="true">→</span>' : ''}<div class="chain-step ${state}">
          <div class="chain-pic">${pic}</div>
          <div><div class="eyebrow">${SQ_NAME[st.key]}</div><b>${esc(label)}</b>${off && visible ? `<div class="muted small">planned ${esc(caseName(st.planned))}</div>` : ''}</div></div>`; }).join('')}</div>`;
    $('#sqLive').innerHTML = isoSVG(T.state, 'live');
    $('#sqTarget').innerHTML = isoSVG(SQ.target, 'live');
    $('#optSqGuide').checked = guide; $('#optSqShow').checked = show; $('#optSqAlgs').checked = store.seq.algs; $('#optSqWeak').checked = store.seq.weak;
    $('#optSqShow').closest('label').hidden = !guide;
    play($('#seqHead'), 'seqHead', SQ.setup.map(m => m.f + '' + m.n).join(''), 'a-rise');
    renderSeqResult();
    const stage = $('#sqStage');
    if (!T.known) {
      stage.innerHTML = `<div class="callout warn"><b>Solve your cube first.</b> Your cube says it isn't solved, so I can't guide the scramble yet. Solve it, or press <i>My cube is solved</i> if it already is.</div>`;
      return;
    }
    if (SQ.phase === 'scramble') {
      const plan = C.simplify(C.invert(T.hist).concat(SQ.setup));
      const p = matchGroups(plan, SQ.groups);
      let done = 0;
      const chipsHtml = SQ.groups.map((g, gi) => g.map(m => {
        let cls = '';
        if (gi < p.done) { cls = 'done'; done++; } else if (gi === p.done) cls = 'current' + (p.partial ? ' partial' : '');
        return `<span class="mv ${cls}">${C.fmt([m])}</span>`;
      }).join('')).join('');
      const fresh = !T.hist.length || p.done > 0 || p.partial;
      stage.innerHTML = `
        <div class="step-label"><button class="link" data-notation>What do the letters mean?</button><span class="num">1</span> Scramble. ${holdText()}, and turn:</div>
        ${p.off ? `<div class="callout bad" style="margin-bottom:12px">${fresh ? 'Wrong turn.' : 'Your cube is not solved yet.'} First do <span class="moves inline">${chips(p.off, null, 'fix')}</span> then continue with the highlighted move.</div>` : ''}
        <div class="moves scramble">${chipsHtml}</div>
        <div class="muted small">${done} of ${SQ.setup.length} turns done. A full scramble: solve it all, cross first on the bottom.${guide ? ' Follow the guide and you finish on the OLL and PLL above.' : ''}</div>`;
      playChips($('#sqStage .moves.scramble'), 'sqChips', SQ.setup.map(m => m.f + '' + m.n).join(''));
      return;
    }
    const cur = SQ.steps[Math.min(SQ.cur, SQ.steps.length - 1)];
    const algFor = st => { const id = st.actual && st.actual !== 'skip' ? st.actual : guide ? st.planned : null; return id ? findCase(id) : null; };
    const stepsHtml = `<div class="sq-steps">${SQ.steps.map((st, i) => {
      const state = st.end != null ? 'done' : solving && i === SQ.cur ? 'now' : '';
      const time = st.end != null ? fmtMs(st.end - st.start) : state === 'now' ? fmtMs(now() - st.start) : '—';
      return `<div class="sq-step ${state}" data-i="${i}"><span>${SQ_NAME[st.key]}</span><b>${time}</b>${st.end != null && st.recog ? `<i>${fmtMs(st.recog)} ${i ? 'to recognise' : 'inspecting'}</i>` : ''}</div>`; }).join('')}</div>`;
    let help = '';
    if (guide && (cur.key === 'cross' || cur.key === 'f2l')) help = `<div class="sq-guide"><div class="eyebrow">Guide · ${SQ_NAME[cur.key]}</div>${guideHTML(cur)}</div>`;
    else if (store.seq.algs && (cur.key === 'oll' || cur.key === 'pll') && algFor(cur)) help = `<div class="sq-guide"><div class="eyebrow">${esc(caseName(algFor(cur).id))}</div><div class="sq-alg">${esc(algOf(algFor(cur)))}</div></div>`;
    if (SQ.phase === 'ready') {
      stage.innerHTML = `<div class="step-label"><span class="num">2</span> Set! Inspect, then start with the cross. The clock starts on your first turn.</div>
        <div id="sqTimer" class="big-timer ready">0.00</div>${help}${stepsHtml}`;
      return;
    }
    stage.innerHTML = `<div class="step-label"><span class="num">3</span> Go: ${esc(SQ_NAME[cur.key])}</div>
      <div id="sqTimer" class="big-timer">${fmtMs(now() - SQ.t0)}</div>
      <div class="muted small">${SQ.qt} turns</div>${help}${stepsHtml}`;
  }
  function renderSeqResult() {
    const el = $('#sqResult'), r = lastSeq;
    if (!r) { el.innerHTML = ''; return; }
    queueMicrotask(() => play(el, 'sqResult', r, 'a-rise'));
    const S = seqStats();
    const algTurns = id => { const c = id && id !== 'skip' && findCase(id); return c ? movesOf(c).reduce((a, m) => a + (m.n === 2 ? 2 : 1), 0) : null; };
    const off = r.steps.filter(s => s.planned && s.actual && s.actual !== s.planned && s.actual !== 'skip');
    el.innerHTML = `<div class="result clean" style="display:block">
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="rt">${fmtMs(r.t)}</div><div>${r.qt} turns${r.t ? ` · ${(r.qt / (r.t / 1000)).toFixed(1)} TPS` : ''}<br><span>Last solve${r.guide ? ' · guided' : ''}</span></div></div>
      <table class="steps sq-table"><thead><tr><th>Step</th><th>Case</th><th>Recognise</th><th>Execute</th><th>Total</th><th>Turns</th><th>Your avg</th></tr></thead><tbody>
      ${r.steps.map((s, k) => { const tt = s.end - s.start, a = S[s.actual]; const at = algTurns(s.actual);
        return `<tr><td><span class="sdot" style="background:var(${STEP_VAR[k]})"></span>${SQ_NAME[s.key]}</td>
        <td>${s.key === 'cross' || s.key === 'f2l' ? '<span class="muted">—</span>' : esc(caseName(s.actual))}${off.includes(s) && r.guide ? ' <span class="muted small">(planned ' + esc(caseName(s.planned)) + ')</span>' : ''}</td>
        <td class="n">${fmtMs(s.recog)}</td><td class="n">${fmtMs(s.end - s.first)}</td><td class="n">${fmtMs(tt)}</td>
        <td class="n">${s.turns}${at ? `<span class="muted"> / ${at}</span>` : ''}</td>
        <td class="n ${a && a.n > 1 ? (tt <= a.avg ? 'good' : 'bad') : 'muted'}">${a && a.n > 1 ? fmtMs(a.avg) : '—'}</td></tr>`; }).join('')}
      </tbody></table>
      ${off.length && r.guide ? `<p class="muted small">You got ${off.map(s => esc(caseName(s.actual))).join(' and ')} instead of the plan, because a step before it was solved differently from the guide. It's recorded as the case you actually got.</p>` : ''}
      <p class="muted small">Recognise is the pause between finishing the step before and your first turn (for the cross, your inspection). Turns shows yours / the library algorithm.</p>
    </div>`;
  }

  // ---------------------------------------------------------------- recognition: name the case
  // A normal-looking scramble (from the solver, so it doesn't give the algorithm away) that leaves
  // F2L solved with an OLL or PLL case on top. Do it, look at your cube, pick the case.
  let RQ = null;
  const recogKind = () => store.seq.rkind === 'both' ? (Math.random() < 0.5 ? 'oll' : 'pll') : store.seq.rkind;
  function recogStats() {
    const m = {};
    for (const r of store.seq.recog) {
      const e = m[r.id] || (m[r.id] = { id: r.id, k: r.kind, n: 0, ok: 0, ms: 0, okMs: 0 });
      e.n++; if (r.ok) { e.ok++; e.okMs += r.ms; }
    }
    Object.values(m).forEach(e => { e.acc = e.ok / e.n; e.avg = e.ok ? e.okMs / e.ok : null; });
    return m;
  }
  function pickRecogCase(k) {
    const all = sqCases(k).map(c => c.id);
    let ids = (store.seq.pool[k] || []).length ? store.seq.pool[k] : all;
    if (ids.length > 1 && RQ && RQ.c) ids = ids.filter(id => id !== RQ.c.id);
    if (store.seq.weak) {
      const S = recogStats(), avgs = ids.map(id => S[id] && S[id].avg).filter(Boolean).sort((a, b) => a - b);
      const med = avgs.length ? avgs[avgs.length >> 1] : 1;
      const w = ids.map(id => { const e = S[id]; return !e ? 2 : (e.avg ? Math.pow(e.avg / med, 2) : 2) * (1 + 3 * (1 - e.acc)); });  // slow, missed and unseen come up more
      let r = Math.random() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < ids.length; i++) { r -= w[i]; if (r <= 0) return findCase(ids[i]); }
    }
    return findCase(ids[Math.floor(Math.random() * ids.length)]);
  }
  function genRecog() {
    const kind = recogKind(), c = pickRecogCase(kind);
    let ll = randU().concat(movesOf(c), randU());
    if (kind === 'oll') { const pl = sqCases('pll')[Math.floor(Math.random() * 21)]; ll = ll.concat(movesOf(pl), randU()); }  // any permutation underneath
    const target = C.applyMoves(SOLVED, C.invert(ll));
    const fromSolved = window.Solver.scrambleFor(target, { maxLen: 21, ms: 200 });
    // Scramble from wherever the cube is now: M with current·M = target
    let moves = fromSolved;
    if (T.known && !C.isSolved(T.state)) {
      try {
        const m2 = window.Solver.solve(C.applyMoves(SOLVED, C.invert(fromSolved).concat(T.hist)), { maxLen: 21, ms: 200 });
        if (C.sameState(C.applyMoves(T.state, m2), target)) moves = m2;
      } catch (e) { /* fall back to scrambling from solved */ }
    }
    RQ = { kind, c, target, moves, groups: C.groups(moves), mv: [], phase: 'scramble', fromSolved: moves === fromSolved, t0: null, guess: null };
    stopTimer();
    if (T.known && C.sameState(T.state, target)) recogReady();
  }
  function recogReady(picture) { RQ.phase = 'guess'; RQ.t0 = now(); RQ.picture = !!picture; startTimer(); }
  function recogMove(m) {
    if (!RQ) return;
    if (RQ.phase === 'scramble') { RQ.mv.push(m); if (C.sameState(T.state, RQ.target)) recogReady(); }
    render();
  }
  // Is the picked case right? Any case whose algorithm (after some U turn) does the job counts.
  function recogCorrect(id) {
    const c = findCase(id);
    for (let a = 0; a < 4; a++) {
      const st = C.applyMoves(withU(RQ.target, a), movesOf(c));
      if (RQ.kind === 'oll' ? ollDone(st, DFACE) : solvedUpToAuf(st)) return true;
    }
    return false;
  }
  function recogAnswer(id) {
    if (!RQ || RQ.phase !== 'guess') return;
    const ms = Math.round(now() - RQ.t0), ok = recogCorrect(id);
    stopTimer();
    RQ.phase = 'answered'; RQ.guess = id; RQ.ok = ok; RQ.ms = ms;
    store.seq.recog.push({ d: Date.now(), kind: RQ.kind, id: RQ.c.id, guess: id, ok, ms, pic: RQ.picture || undefined });
    if (store.seq.recog.length > 2000) store.seq.recog.shift();
    save();
    announce(ok ? `Correct, ${caseName(RQ.c.id)}, in ${fmtMs(ms)} seconds.` : `Not quite. It was ${caseName(RQ.c.id)}.`);
    render();
  }
  function recogTick() {
    const el = $('#rqTimer');
    if (el && RQ && RQ.phase === 'guess') el.textContent = fmtMs(now() - RQ.t0);
  }
  function renderRecog() {
    if (!RQ) genRecog();
    renderSeqPane();
    const box = $('#recog');
    const kindSeg = `<div class="seg" data-key="p" data-key-cycle role="group" aria-label="Which cases">${[['oll', 'OLL'], ['pll', 'PLL'], ['both', 'Both']].map(([k, l]) => `<button data-rq-kind="${k}" class="${store.seq.rkind === k ? 'on' : ''}" aria-pressed="${store.seq.rkind === k}">${l}</button>`).join('')}</div>`;
    let body;
    if (!T.known) body = `<div class="callout warn"><b>Solve your cube first.</b> Your cube says it isn't solved, so I can't guide the scramble yet. Solve it, or press <i>My cube is solved</i> if it already is.</div>`;
    else if (RQ.phase === 'scramble') {
      const plan = C.simplify(C.invert(RQ.mv).concat(RQ.moves)), p = matchGroups(plan, RQ.groups);
      let done = 0;
      const chipsHtml = RQ.groups.map((g, gi) => g.map(m => { let cls = ''; if (gi < p.done) { cls = 'done'; done++; } else if (gi === p.done) cls = 'current' + (p.partial ? ' partial' : ''); return `<span class="mv ${cls}">${C.fmt([m])}</span>`; }).join('')).join('');
      body = `<div class="step-label"><button class="link" data-notation>What do the letters mean?</button><span class="num">1</span> Scramble${RQ.fromSolved ? '' : ' from where your cube is now'}. ${holdText()}, and turn:</div>
        ${p.off ? `<div class="callout bad" style="margin-bottom:12px">Wrong turn. First do <span class="moves inline">${chips(p.off, null, 'fix')}</span> then continue with the highlighted move.</div>` : ''}
        <div class="moves scramble">${chipsHtml}</div>
        <div class="rq-row"><span class="muted small">${done} of ${RQ.moves.length} turns done. Then look at the top of your cube and say which ${RQ.kind.toUpperCase()} it is. The clock starts when the scramble is done.</span>
        <button class="btn" data-rq-picture data-key="v">No cube? Show me the case</button></div>`;
    } else {
      const answered = RQ.phase === 'answered';
      const pool = (store.seq.pool[RQ.kind] || []).length ? store.seq.pool[RQ.kind] : sqCases(RQ.kind).map(c => c.id);
      const opts = sqCases(RQ.kind).filter(c => pool.includes(c.id) || (answered && (c.id === RQ.c.id || c.id === RQ.guess)));
      const groups = [...new Set(opts.map(c => c.group || ''))];
      const grid = groups.map(g => `<div class="rq-group">${g && groups.length > 1 ? `<div class="eyebrow">${esc(g)}</div>` : ''}<div class="rq-grid">${opts.filter(c => (c.group || '') === g).map(c => {
        const right = answered && recogCorrect(c.id), picked = answered && c.id === RQ.guess;
        return `<button class="pool-thumb rq-opt ${right ? 'right' : ''} ${picked && !right ? 'wrong' : ''}" data-rq-pick="${c.id}" ${answered ? 'disabled' : ''} title="${esc(c.name)}">${sqThumb(c.id)}<span>${esc(c.name.replace(' perm', '').replace('OLL ', ''))}</span></button>`; }).join('')}</div></div>`).join('');
      const S = recogStats()[RQ.c.id];
      const verdict = !answered ? '' : RQ.ok
        ? `<div class="rq-verdict good"><b>Correct</b> · ${esc(caseName(RQ.c.id))} in ${fmtMs(RQ.ms)}${S && S.n > 1 && S.avg ? ` <span class="muted">(your average ${fmtMs(S.avg)})</span>` : ''}</div>`
        : `<div class="rq-verdict bad"><b>Not quite.</b> You picked ${esc(caseName(RQ.guess))}; it was <b>${esc(caseName(RQ.c.id))}</b>.</div>`;
      body = `<div class="rq-top">
          <div class="rq-pic">${RQ.picture || answered ? caseSVG(RQ.c, RQ.target, 'big') : `<div class="rq-look">Look at<br>your cube</div>`}</div>
          <div><div class="step-label"><span class="num">2</span> ${answered ? 'Answer' : `Which ${RQ.kind.toUpperCase()} is it?`}</div>
            <div id="rqTimer" class="big-timer">${fmtMs(answered ? RQ.ms : now() - RQ.t0)}</div>
            ${verdict}
            ${answered ? `<div class="sq-alg" style="margin:8px 0 12px">${esc(algOf(RQ.c))}</div><button class="btn primary" data-rq-next data-key="Enter">Next case</button>` : ''}
          </div></div>
        ${grid}`;
    }
    box.innerHTML = `<div class="rq-head"><div class="eyebrow">Sequences · recognition</div>${kindSeg}</div>${body}`;
    if (RQ.phase === 'scramble') playChips($('#recog .moves.scramble'), 'rqChips', RQ.moves.map(m => m.f + '' + m.n).join(''));
    if (RQ.phase === 'answered') play($('.rq-verdict'), 'rqVerdict', RQ.ms + RQ.guess, 'a-rise');
  }
  let seqPaneKey = '';
  function renderSeqPane() {
    const q = store.seq;
    const key = JSON.stringify([q.mode, q.pool, q.open, q.hist.length, q.recog.length, store.overrides, document.documentElement.dataset.theme]);
    if (key === seqPaneKey && $('#seqPane').firstChild) return;              // nothing in the panel changed
    seqPaneKey = key;
    const S = seqStats();
    const poolBox = k => {
      const cs = sqCases(k), sel = q.pool[k];
      const groups = [...new Set(cs.map(c => c.group).filter(Boolean))];
      const label = sel.length ? `${sel.length} picked` : `Any of ${cs.length}`;
      return `<details class="pool" ${q.open === k ? 'open' : ''} data-pool="${k}">
        <summary><svg class="ic chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>${SQ_NAME[k]} cases <span class="pool-n">${label}</span></summary>
        <div class="pool-body">
          <div class="pool-groups"><button class="chip ${sel.length ? '' : 'on'}" data-sq-clear="${k}">Any</button><button class="chip" data-sq-group="${k}|2-look">2-look</button>${groups.map(g => `<button class="chip ${cs.filter(c => c.group === g).every(c => sel.includes(c.id)) && sel.length ? 'on' : ''}" data-sq-group="${k}|${esc(g)}">${esc(g)}</button>`).join('')}</div>
          <div class="pool-grid">${cs.map(c => `<button class="pool-thumb ${sel.includes(c.id) ? 'on' : ''}" data-sq-pick="${k}|${c.id}" title="${esc(c.name)}" aria-pressed="${sel.includes(c.id)}">${sqThumb(c.id)}<span>${esc(c.name.replace(' perm', '').replace('OLL ', ''))}</span></button>`).join('')}</div>
        </div></details>`;
    };
    if (q.mode === 'recog') {
      const R = q.recog, last = R.slice(-50), RS = Object.values(recogStats());
      const acc = last.length ? Math.round(last.filter(r => r.ok).length / last.length * 100) : null;
      const okT = last.filter(r => r.ok).map(r => r.ms), avgT = okT.length ? okT.reduce((a, b) => a + b, 0) / okT.length : null;
      const weak = RS.filter(e => e.n >= 2).sort((a, b) => (a.acc - b.acc) || ((b.avg || 0) - (a.avg || 0))).slice(0, 6);
      const mix = {}; R.filter(r => !r.ok).forEach(r => { const k = r.id + '|' + r.guess; mix[k] = (mix[k] || 0) + 1; });
      const mixes = Object.entries(mix).sort((a, b) => b[1] - a[1]).slice(0, 5);
      $('#seqPane').innerHTML = `
        <div class="eyebrow" style="margin-bottom:6px">Cases to practise</div>
        <p class="muted small" style="margin:0 0 12px">Pick none for every case.</p>
        ${['oll', 'pll'].map(poolBox).join('')}
        <div class="stat-grid rq-stats"><div><b>${acc == null ? '—' : acc + '%'}</b><span>Correct, last 50</span></div><div><b>${avgT == null ? '—' : fmtMs(avgT)}</b><span>Avg time</span></div><div><b>${R.length}</b><span>Cases</span></div></div>
        ${weak.length ? `<h4 class="vs-h4">Needs work</h4><ol class="sq-slow">${weak.map(e => `<li><button data-sq-focus="${e.k}|${e.id}" title="Practise only this case">${sqThumb(e.id)}<span class="vh-main"><b>${esc(caseName(e.id))}</b><small>${e.ok}/${e.n} right</small></span><span class="n">${e.avg ? fmtMs(e.avg) : '—'}</span></button></li>`).join('')}</ol>` : ''}
        ${mixes.length ? `<h4 class="vs-h4">Mix-ups</h4><ol class="sq-hist">${mixes.map(([k, n]) => { const [a, b] = k.split('|'); return `<li><span>${esc(caseName(a))} <span class="muted">taken for</span> ${esc(caseName(b))}</span><b>${n}×</b></li>`; }).join('')}</ol>` : ''}`;
      return;
    }
    const slow = Object.values(S).filter(e => e.n >= 2).sort((a, b) => b.avg - a.avg).slice(0, 6);
    $('#seqPane').innerHTML = `
      <div class="eyebrow" style="margin-bottom:6px">Cases to land on</div>
      <p class="muted small" style="margin:0 0 12px">With the guide on, every full solve ends on one of these. Pick none for any case.</p>
      ${['oll', 'pll'].map(poolBox).join('')}
      ${slow.length ? `<h4 class="vs-h4">Your slowest cases</h4><ol class="sq-slow">${slow.map(e => `<li><button data-sq-focus="${e.k}|${e.id}" title="Practise only this case">${sqThumb(e.id)}<span class="vh-main"><b>${esc(caseName(e.id))}</b><small>${e.n} times · ${fmtMs(e.recAvg)} recognising</small></span><span class="n">${fmtMs(e.avg)}</span></button></li>`).join('')}</ol>` : ''}
      <h4 class="vs-h4">Recent</h4>
      <ol class="sq-hist">${q.hist.slice().reverse().slice(0, 15).map(h => `<li><span>${h.steps.filter(s => s.key === 'oll' || s.key === 'pll').map(s => esc(caseName(s.actual))).join(' → ')}</span><b>${fmtMs(h.t)}</b></li>`).join('') || '<li class="muted">No solves yet.</li>'}</ol>`;
  }
  function seqPoolChanged() { save(); if (store.seq.mode === 'recog') { if (!RQ || RQ.phase !== 'guess') genRecog(); } else if (!SQ || SQ.phase === 'scramble') genSeq(); render(); }
  // ---------------------------------------------------------------- learning path
  const MASTER_STREAK = 3;
  function bestAo5() {
    const list = store.speed.times;
    let best = null;
    for (let i = 5; i <= list.length; i++) {
      const a = avgN(list.slice(0, i), 5);
      if (a != null && (best == null || a < best)) best = a;
    }
    return best;
  }
  // Status of every step: done / current / locked, plus progress numbers.
  function pathStatus() {
    let open = true;
    const ao5 = bestAo5(), solves = store.speed.times.length;
    return window.PATH.map(lv => {
      let have, need, met;
      if (lv.kind === 'algs') {
        need = lv.cases.length;
        have = lv.cases.filter(id => store.stats[id] && store.stats[id].mastered).length;
        met = have === need;
      } else if (lv.goal.solves) {
        need = lv.goal.solves; have = Math.min(solves, need); met = solves >= need;
      } else {
        need = lv.goal.ao5; have = ao5; met = ao5 != null && ao5 <= need;
      }
      if (store.pathDone[lv.id]) met = true;
      const status = !open ? 'locked' : met ? 'done' : 'current';
      if (!met) open = false;
      return { lv, have, need, met, status };
    });
  }
  let pathDoneIds = null;
  function checkPathProgress() {
    const st = pathStatus();
    const done = st.filter(s => s.status === 'done').map(s => s.lv.id);
    if (pathDoneIds) {
      const fresh = done.filter(id => !pathDoneIds.includes(id));
      pathJustDone = pathJustDone.concat(fresh);
      if (fresh.length) {
        const next = st.find(s => s.status === 'current');
        toast(`Path step complete: ${st.find(s => s.lv.id === fresh[fresh.length - 1]).lv.title}${next ? `. Next up: ${next.lv.title}` : '. You finished the path!'}`);
      }
    }
    let changed = false;
    for (const id of done) if (!store.pathDone[id]) { store.pathDone[id] = Date.now(); changed = true; }
    if (changed) save();
    pathDoneIds = done;
  }

  let pathJustDone = [];
  function renderPath() {
    const st = pathStatus();
    const doneCount = st.filter(s => s.status === 'done').length;
    // Fill animates from where it was last shown (transform only, no width animation).
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = $('#pathHead .path-progress div');
      if (bar) bar.style.transform = `scaleX(${doneCount / st.length})`;
      seen.pathRatio = doneCount / st.length;
      pathJustDone = [];
    }));
    $('#pathHead').innerHTML = `
      <div class="eyebrow">From the beginner method to full CFOP</div>
      <h2>Your path</h2>
      <p class="muted">Each step unlocks the next. Algorithm steps are done when every case is <b>mastered</b>: ${MASTER_STREAK} clean solves in a row in <i>Recall</i> mode (algorithm hidden).
        Practise in <i>Learn</i> mode first if the moves are new. Milestones are done with timed solves in Speed solve.</p>
      <div class="path-progress" role="progressbar" aria-label="Path progress" aria-valuemin="0" aria-valuemax="${st.length}" aria-valuenow="${doneCount}"><div style="transform:scaleX(${seen.pathRatio ?? doneCount / st.length})"></div></div>
      <div class="muted small">${doneCount} of ${st.length} steps done</div>
      <div class="save-row">
        <span class="muted small">Progress saves automatically in this browser${store.savedAt ? `, last at ${new Date(store.savedAt).toLocaleString()}` : ''}. Finished steps stay finished, even if you clear stats or times.</span>
        <button class="btn" data-export>Download backup</button>
        <label class="btn">Restore backup<input type="file" accept=".json,application/json" data-import hidden></label>
      </div>`;
    $('#pathList').innerHTML = st.map((s, i) => {
      const lv = s.lv;
      let prog = '', btn = '';
      if (lv.kind === 'algs') {
        const thumbs = lv.cases.map(id => {
          const c = findCase(id), cs = store.stats[id];
          const cls = cs && cs.mastered ? 'm' : cs && cs.n ? 'p' : '';
          return `<div class="pthumb ${cls}" title="${esc(c.name)}${cs && cs.mastered ? ' · mastered' : cs ? ` · recall streak ${cs.streak || 0}/${MASTER_STREAK}` : ''}">${caseSVG(c, caseState(algOf(c)))}</div>`;
        }).join('');
        prog = `<div class="pthumbs">${thumbs}</div><div class="muted small">${s.have} of ${s.need} mastered</div>`;
        btn = s.status === 'locked' ? '' : `<button class="btn ${s.status === 'current' ? 'primary' : ''}" data-practice="${lv.id}" ${s.status === 'current' ? 'data-key="p"' : ''}>${s.status === 'done' ? 'Review' : 'Practise'}</button>`;
      } else {
        prog = lv.goal.solves
          ? `<div class="muted small">${s.have} of ${s.need} solves</div>`
          : `<div class="muted small">Best average of 5: <b>${fmtMs(s.have)}</b> · goal ${fmtMs(s.need)}</div>`;
        btn = s.status === 'locked' ? '' : `<button class="btn ${s.status === 'current' ? 'primary' : ''}" data-view="speed" ${s.status === 'current' ? 'data-key="p"' : ''}>Speed solve</button>`;
      }
      const icon = s.status === 'done' ? ICON.check : s.status === 'locked' ? ICON.lock : i + 1;
      return `<div class="pstep ${s.status}">
        <div class="pnum ${pathJustDone.includes(lv.id) ? 'a-pop' : ''}" ${s.status === 'locked' ? 'aria-label="Locked"' : s.status === 'done' ? 'aria-label="Done"' : ''}>${icon}</div>
        <div class="pbody">
          <div class="ptitle">${esc(lv.title)} <span class="pkind">${lv.kind === 'algs' ? `${lv.cases.length} alg${lv.cases.length > 1 ? 's' : ''}` : 'milestone'}</span></div>
          <p>${esc(lv.desc)}</p>
          ${s.status === 'locked' ? '' : prog}
        </div>
        <div class="pbtn">${btn}</div>
      </div>`;
    }).join('');
  }

  function practicePath(id) {
    const key = 'PATH-' + id;
    store.settings.set = key;
    const anyTried = sets()[key].cases.some(c => store.stats[c.id] && store.stats[c.id].n);
    if (!anyTried) store.settings.mode = 'learn';
    store.settings.view = 'train'; save();
    nextDrill();
  }

  // ---------------------------------------------------------------- notation key
  // Each entry: axis = turn axis (clockwise as seen from that side), layer = which slab moves.
  const NOTATION = [
    { group: 'Face turns', items: [
      ['R', [1, 0, 0], 'face', 1, 'Right layer, clockwise. The front of it moves up.'],
      ['L', [-1, 0, 0], 'face', 1, 'Left layer, clockwise as seen from the left. The front moves down.'],
      ['U', [0, 1, 0], 'face', 1, 'Top layer, clockwise from above. The front moves to the left.'],
      ['D', [0, -1, 0], 'face', 1, 'Bottom layer, clockwise from below. The front moves to the right.'],
      ['F', [0, 0, 1], 'face', 1, 'Front layer, clockwise facing it. The top moves to the right.'],
      ['B', [0, 0, -1], 'face', 1, 'Back layer, clockwise as seen from behind. The top moves to the left.'],
    ] },
    { group: 'Modifiers', items: [
      ["R'", [1, 0, 0], 'face', -1, "A prime (') means counter-clockwise, the opposite way. R' moves the front of the right layer down."],
      ['R2', [1, 0, 0], 'face', 2, 'A 2 means a half turn (180°). Either direction works.'],
    ] },
    { group: 'Wide turns', items: [
      ['r', [1, 0, 0], 'wide', 1, 'Lowercase (or Rw) means wide: the right layer and the middle together, turning like R. l, u, d, f and b work the same way.'],
    ] },
    { group: 'Slice turns', items: [
      ['M', [-1, 0, 0], 'slice', 1, 'Middle slice between L and R, turning like L: the front moves down. On a smart cube this counts as two turns.'],
      ['E', [0, -1, 0], 'slice', 1, 'Equator slice between U and D, turning like D: the front moves to the right.'],
      ['S', [0, 0, 1], 'slice', 1, 'Standing slice between F and B, turning like F: the top moves to the right.'],
    ] },
    { group: 'Whole-cube rotations', items: [
      ['x', [1, 0, 0], 'all', 1, 'Turn the whole cube like R. The front comes to the top. No layer moves against another.'],
      ['y', [0, 1, 0], 'all', 1, 'Turn the whole cube like U. The right side comes to the front.'],
      ['z', [0, 0, 1], 'all', 1, 'Turn the whole cube like F. The left side comes to the top.'],
    ] },
  ];
  function moveDiagram(axis, kind, amount) {
    const c30 = Math.cos(Math.PI / 6);
    const P = v => [(v[0] - v[2]) * c30, -v[1] + (v[0] + v[2]) * 0.5];
    const pt = v => P(v).map(x => x.toFixed(3)).join(',');
    const d3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const inLayer = pos => { const d = d3(pos, axis); return kind === 'face' ? d === 1 : kind === 'wide' ? d >= 0 : kind === 'slice' ? d === 0 : true; };
    const out = [];
    for (let f = 0; f < 3; f++) for (let row = 0; row < 3; row++) for (let colm = 0; colm < 3; colm++) {
      const i = f * 9 + row * 3 + colm;
      const n = ISO.n[f], r = ISO.r[f], d = ISO.d[f];
      const ctr = [0, 1, 2].map(k => n[k] * 1.5 + r[k] * (colm - 1) + d[k] * (row - 1));
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => pt([0, 1, 2].map(k => ctr[k] + r[k] * a * 0.45 + d[k] * b * 0.45)));
      const lit = inLayer(C.STICKERS[i].pos);
      out.push(`<polygon points="${pts.join(' ')}" class="sti${lit ? '' : ' dim'}"${lit ? ` fill="${homeHex(f)}"` : ''}/>`);
    }
    // Arrow along the moving strip, on the front face (or the top face for F/B/S/z turns).
    const nv = axis[2] !== 0 ? [0, 1, 0] : [0, 0, 1];
    const k = kind === 'face' ? 1 : kind === 'wide' ? 0.5 : 0;
    const c = [0, 1, 2].map(j => nv[j] * 1.56 + axis[j] * k);
    const rc = C.rotCW(c, axis);
    let dir = [0, 1, 2].map(j => rc[j] - c[j]);
    const along = d3(dir, nv); dir = dir.map((x, j) => x - along * nv[j]);
    const len = Math.hypot(...dir); dir = dir.map(x => x / len * (amount < 0 ? -1 : 1));
    const a = P([0, 1, 2].map(j => c[j] - dir[j] * 1.15)), b = P([0, 1, 2].map(j => c[j] + dir[j] * 1.15));
    const ux = b[0] - a[0], uy = b[1] - a[1], ul = Math.hypot(ux, uy), hx = ux / ul, hy = uy / ul;
    const tip = b, base = [b[0] - hx * 0.42, b[1] - hy * 0.42];
    const wing = (sgn) => [base[0] - hy * 0.26 * sgn, base[1] + hx * 0.26 * sgn].map(x => x.toFixed(3)).join(',');
    out.push(`<line x1="${a[0].toFixed(3)}" y1="${a[1].toFixed(3)}" x2="${base[0].toFixed(3)}" y2="${base[1].toFixed(3)}" class="arrow-l" stroke-width="0.17" stroke-linecap="round"/>`);
    out.push(`<polygon points="${tip.map(x => x.toFixed(3)).join(',')} ${wing(1)} ${wing(-1)}" class="arrow-f"/>`);
    if (amount === 2) out.push(`<text x="${(tip[0] + hy * 0.5).toFixed(3)}" y="${(tip[1] - hx * 0.5 + 0.2).toFixed(3)}" font-size="0.7" font-weight="700" class="arrow-f" text-anchor="middle" font-family="monospace">×2</text>`);
    return `<svg viewBox="-2.75 -3.15 5.5 6.3" xmlns="http://www.w3.org/2000/svg">${out.join('')}</svg>`;
  }
  function openNotation() {
    $('#notationBody').innerHTML = NOTATION.map(g => `<h4>${g.group}</h4><div class="ngrid">${g.items.map(([name, axis, kind, amt, text]) =>
      `<div class="ncard">${moveDiagram(axis, kind, amt)}<div><b>${esc(name)}</b><p>${esc(text)}</p></div></div>`).join('')}</div>`).join('');
    notationReturn = document.activeElement;
    setLayer($('#notation'), true);
    $('#notationClose').focus({ preventScroll: true });
  }
  let notationReturn = null;
  function closeNotation() {
    if ($('#notation').hidden) return;
    setLayer($('#notation'), false);
    const back = notationReturn && notationReturn !== document.body && document.contains(notationReturn) ? notationReturn : document.querySelector('header [data-notation]');
    back.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- events
  document.addEventListener('click', e => {
    const t = e.target;
    const lla = t.closest('[data-ll-auto]');
    if (lla) { store.settings.llAuto = lla.dataset.llAuto === 'on'; save(); render(); return; }
    const tab = t.closest('.set-tab');
    if (tab) { store.settings.set = tab.dataset.set; libFilter = 'all'; save(); if (!D || !selectedIds().includes(D.c.id)) nextDrill(); else render(); return; }
    const f = t.closest('[data-filter]');
    if (f) { libFilter = f.dataset.filter; renderLibrary(); return; }
    if (t.closest('.tick')) return; // checkbox handles itself
    const del = t.closest('[data-del]');
    if (del) {
      store.custom = store.custom.filter(c => c.id !== del.dataset.del); save();
      if (D && D.c.id === del.dataset.del) nextDrill(); else render();
      return;
    }
    const pen = t.closest('[data-pen]');
    if (pen) {
      const [i, v] = pen.dataset.pen.split(',');
      const r = store.speed.times[+i], val = v === 'DNF' ? 'DNF' : 2;
      r.p = r.p === val ? 0 : val; save(); renderTimes(); if (solveOpen >= 0) renderSolve(); return;
    }
    const dt = t.closest('[data-deltime]');
    if (dt) {
      const k = +dt.dataset.deltime;
      if (solveOpen >= 0 && !confirm(`Delete solve ${k + 1}?`)) return;
      store.speed.times.splice(k, 1); save(); renderTimes();
      if (solveOpen >= 0) { solveOpen = Math.min(k, store.speed.times.length - 1); store.speed.times.length ? renderSolve() : closeSolve(); }
      return;
    }
    if (t.closest('[data-pred]')) { predOpen = !predOpen; renderSpeedContent(); $('[data-pred]')?.focus({ preventScroll: true }); return; }
    const sqm = t.closest('[data-sq-mode]');
    if (sqm) { store.seq.mode = sqm.dataset.sqMode; save(); if (store.seq.mode === 'recog' && (!RQ || RQ.phase === 'answered')) genRecog(); if (store.seq.mode === 'solve' && (!SQ || SQ.phase !== 'scramble')) genSeq(); render(); return; }
    const rqk = t.closest('[data-rq-kind]');
    if (rqk) { store.seq.rkind = rqk.dataset.rqKind; store.seq.open = store.seq.rkind === 'both' ? store.seq.open : store.seq.rkind; save(); if (!RQ || RQ.phase !== 'guess') genRecog(); render(); return; }
    const rqp = t.closest('[data-rq-pick]');
    if (rqp) { recogAnswer(rqp.dataset.rqPick); $('[data-rq-next]')?.focus(); return; }
    if (t.closest('[data-rq-next]')) { genRecog(); render(); return; }
    if (t.closest('[data-rq-picture]')) { recogReady(true); render(); return; }
    const sqp = t.closest('[data-sq-pick]');
    if (sqp) { const [k, id] = sqp.dataset.sqPick.split('|'), a = store.seq.pool[k]; const i = a.indexOf(id); i >= 0 ? a.splice(i, 1) : a.push(id); store.seq.open = k; seqPoolChanged(); return; }
    const sqg = t.closest('[data-sq-group]');
    if (sqg) { const [k, g] = sqg.dataset.sqGroup.split('|'); const ids = sqCases(k).filter(c => g === '2-look' ? (c.tags || []).includes('2-look') : c.group === g).map(c => c.id);
      const a = store.seq.pool[k], all = ids.every(id => a.includes(id));
      store.seq.pool[k] = all ? a.filter(id => !ids.includes(id)) : [...new Set(a.concat(ids))]; store.seq.open = k; seqPoolChanged(); return; }
    const sqc = t.closest('[data-sq-clear]');
    if (sqc) { store.seq.pool[sqc.dataset.sqClear] = []; store.seq.open = sqc.dataset.sqClear; seqPoolChanged(); return; }
    const sqf = t.closest('[data-sq-focus]');
    if (sqf) { const [k, id] = sqf.dataset.sqFocus.split('|'); store.seq.pool[k] = [id]; if (store.seq.mode === 'recog') store.seq.rkind = k; else store.seq.guide = true; toast(`Practising only ${caseName(id)}. Pick "Any" to go back.`); seqPoolChanged(); return; }
    const vst = t.closest('[data-vs-start]');
    if (vst) { const id = vst.dataset.vsStart; vsStart(id === 'quick' ? (vsQuick || (newQuick(), vsQuick)) : BOTS.find(b => b.id === id)); return; }
    if (t.closest('[data-vs-rematch]')) { vsStart(VS.bot); return; }
    if (t.closest('[data-vs-shuffle]')) { newQuick(); render(); return; }
    if (t.closest('[data-vs-lobby]')) { VS = null; render(); return; }
    if (t.closest('[data-vs-quit]')) {
      if (SP && SP.phase === 'solve') { if (confirm('Give up this race? It counts as a loss.')) vsGiveUp(); }
      else { VS = null; SP = null; stopTimer(); render(); }
      return;
    }
    if (t.closest('[data-vs-reset]')) { if (confirm('Reset your versus rating and race history? Speed solve times stay.')) { store.versus = { rating: null, games: [], peak: null }; save(); newQuick(); render(); } return; }
    const so = t.closest('[data-solve]');
    if (so) { openSolve(+so.dataset.solve); return; }
    const sn = t.closest('[data-solve-nav]');
    if (sn) { solveOpen = Math.max(0, Math.min(store.speed.times.length - 1, solveOpen + +sn.dataset.solveNav)); renderSolve(); return; }
    const cp = t.closest('[data-copy-scr]');
    if (cp) { navigator.clipboard?.writeText(store.speed.times[+cp.dataset.copyScr].scr).then(() => toast('Scramble copied'), () => toast('Could not copy')); return; }
    if (t.closest('#solveClose') || t.id === 'solveModal') { closeSolve(); return; }
    const cs = t.closest('.case');
    if (cs) { nextDrill(findCase(cs.dataset.id)); return; }
    const mode = t.closest('[data-mode]');
    if (mode) { store.settings.mode = mode.dataset.mode; save(); if (D && D.phase !== 'solve') D.revealed = store.settings.mode === 'learn'; render(); return; }
    if (t.closest('[data-notation]')) { openNotation(); return; }
    if (t.closest('[data-export]')) { exportBackup(); return; }
    if (t.closest('#notationClose') || t.id === 'notation') { closeNotation(); return; }
    const pr = t.closest('[data-practice]');
    if (pr) { practicePath(pr.dataset.practice); return; }
    const vw = t.closest('[data-view]');
    if (vw) { setView(vw.dataset.view); return; }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.tick) {
      const setKey = store.settings.set;
      const cur = new Set(selectedIds());
      if (t.checked) cur.add(t.dataset.tick); else cur.delete(t.dataset.tick);
      store.selected[setKey] = [...cur]; save(); renderLibrary();
      if (!D && cur.size) nextDrill();
    }
  });
  const on = (sel, ev, fn) => $(sel).addEventListener(ev, fn);
  on('#btnConnect', 'click', () => GC.connected ? disconnect() : GC.reconnecting ? (GC.manual = true, clearTimeout(GC.retryTimer), GC.reconnecting = false, render()) : connect());
  on('#btnSolved', 'click', () => resetSolved('Marked as solved'));
  on('#btnSkip', 'click', () => { stopTimer(); nextDrill(); });
  on('#btnReveal', 'click', () => { if (D) { D.revealed = true; if (D.phase === 'solve') D.dirty = true; render(); } });
  on('#btnEdit', 'click', () => {
    if (!D) return;
    const box = $('#editBox');
    box.hidden = !box.hidden;
    $('#editAlg').value = algOf(D.c);
  });
  on('#editSave', 'click', () => {
    const v = $('#editAlg').value.trim();
    if (!C.compile(v).moves.length) { toast('That alg has no moves I can read'); return; }
    if (D.c.alg === v) delete store.overrides[D.c.id]; else store.overrides[D.c.id] = v;
    save(); $('#editBox').hidden = true; nextDrill(findCase(D.c.id));
  });
  on('#editReset', 'click', () => { delete store.overrides[D.c.id]; save(); $('#editBox').hidden = true; nextDrill(findCase(D.c.id)); });
  on('#optAuf', 'change', e => { store.settings.auf = e.target.checked; save(); });
  on('#optRepeat', 'change', e => { store.settings.repeat = e.target.checked; save(); });
  on('#selAll', 'click', () => { store.selected[store.settings.set] = curSet().cases.map(c => c.id); save(); render(); if (!D) nextDrill(); });
  on('#selNone', 'click', () => { store.selected[store.settings.set] = []; save(); render(); });
  on('#selShown', 'click', () => {
    const s = curSet();
    store.selected[store.settings.set] = s.cases.filter(c => libFilter === 'all' || c.group === libFilter || (c.tags || []).includes(libFilter)).map(c => c.id);
    save(); nextDrill();
  });
  on('#customForm', 'submit', e => {
    e.preventDefault();
    const name = $('#cName').value.trim(), alg = $('#cAlg').value.trim(), view = $('#cView').value;
    if (!name || !C.compile(alg).moves.length) { toast('Give it a name and a readable algorithm'); return; }
    const c = { id: 'C-' + Date.now().toString(36), name, alg, view, group: $('#cGroup').value.trim() || 'Custom' };
    store.custom.push(c);
    const sel = store.selected.Custom; if (sel) sel.push(c.id);
    save(); e.target.reset(); nextDrill(findCase(c.id));
  });
  // ---- Appearance: auto (follows the system), light or dark
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const ICON_SUN = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const ICON_MOON = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/></svg>';
  const ICON_AUTO = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor"/></svg>';
  const THEME_NEXT = { auto: 'dark', dark: 'light', light: 'auto' };
  const THEME_NAME = { auto: 'Auto', dark: 'Dark', light: 'Light' };
  // One-time: go back to Auto, since the old header button replaced it with a fixed choice
  if (!store.settings.themeV2) { store.settings.theme = 'auto'; store.settings.themeV2 = true; save(); }
  let themeTimer = 0;
  function applyTheme(animate) {
    const t = store.settings.theme || 'auto';
    const dark = t === 'dark' || (t === 'auto' && darkMQ.matches);
    const root = document.documentElement;
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.add('theme-anim'); clearTimeout(themeTimer);
      themeTimer = setTimeout(() => root.classList.remove('theme-anim'), 320);
    }
    root.dataset.theme = dark ? 'dark' : 'light';
    // The button shows the current setting and moves to the next: Auto → Dark → Light → Auto
    const btn = $('#btnTheme'), next = THEME_NEXT[t];
    const label = `Appearance: ${THEME_NAME[t]}${t === 'auto' ? ` (your computer is ${darkMQ.matches ? 'dark' : 'light'})` : ''}. Click for ${THEME_NAME[next]}.`;
    btn.innerHTML = t === 'auto' ? ICON_AUTO : t === 'dark' ? ICON_MOON : ICON_SUN;
    btn.setAttribute('aria-label', label); btn.title = label;
    document.querySelectorAll('[data-theme-opt]').forEach(b => {
      b.classList.toggle('on', b.dataset.themeOpt === t); b.setAttribute('aria-pressed', b.dataset.themeOpt === t);
    });
  }
  const setTheme = t => { store.settings.theme = t; save(); applyTheme(true); };
  on('#btnTheme', 'click', () => { const n = THEME_NEXT[store.settings.theme || 'auto']; setTheme(n); toast(`Appearance: ${THEME_NAME[n]}${n === 'auto' ? ', following your computer' : ''}`, 1800); });
  document.querySelectorAll('[data-theme-opt]').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.themeOpt)));
  darkMQ.addEventListener('change', () => { if ((store.settings.theme || 'auto') === 'auto') applyTheme(true); });
  applyTheme(false);

  on('#btnSettings', 'click', () => {
    const open = $('#settings').hidden || !$('#settings').classList.contains('open');
    setLayer($('#settings'), open);
    $('#btnSettings').setAttribute('aria-expanded', open);
  });
  function fillColorSelect(sel, val) {
    sel.innerHTML = COLORS.map((c, i) => `<option value="${i}" ${i === val ? 'selected' : ''}>${c.name}</option>`).join('');
  }
  fillColorSelect($('#setTop'), store.settings.top);
  fillColorSelect($('#setFront'), store.settings.front);
  const orientChange = () => {
    const t = +$('#setTop').value, f = +$('#setFront').value;
    const o = orientation(t, f);
    if (!o) { toast('Front colour must sit next to the top colour'); return; }
    store.settings.top = t; store.settings.front = f; ORIENT = o; save();
    thumbCache.clear(); render();
  };
  on('#setTop', 'change', orientChange);
  on('#setFront', 'change', orientChange);
  on('#btnResetStats', 'click', () => {
    if (!confirm('Clear practice times and streaks? Mastered cases, finished path steps and your custom algs stay.')) return;
    for (const id of Object.keys(store.stats)) {
      if (store.stats[id].mastered) store.stats[id] = { n: 0, times: [], recent: [], best: null, mastered: true, streak: 0 };
      else delete store.stats[id];
    }
    save(); render();
  });
  // Backup: a JSON file with everything (path, mastery, stats, times, custom algs, settings).
  function exportBackup() {
    const blob = new Blob([JSON.stringify(Object.assign({ app: 'cubelab', version: 1 }, store), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cubelab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importBackup(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'cubelab' || typeof data.stats !== 'object') throw new Error('not a Cubelab backup');
      if (!confirm('Replace the progress in this browser with this backup?')) return;
      delete data.app; delete data.version;
      localStorage.setItem(KEY, JSON.stringify(data));
      location.reload();
    } catch (e) { toast('Could not restore: ' + e.message); }
  }
  document.addEventListener('change', e => { if (e.target.matches('[data-import]') && e.target.files[0]) importBackup(e.target.files[0]); });
  document.addEventListener('keydown', e => {
    if (solveOpen >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const n = solveOpen + (e.key === 'ArrowLeft' ? -1 : 1);
      if (n >= 0 && n < store.speed.times.length) { solveOpen = n; renderSolve(); }
      return;
    }
    if (e.key === 'Enter' && store.settings.view === 'seq' && store.seq.mode === 'recog' && RQ && RQ.phase === 'answered' && !(e.target.closest && e.target.closest('button, input, select, textarea'))) { e.preventDefault(); genRecog(); render(); return; }
    if (e.key !== 'Escape') return;
    if (solveOpen >= 0) closeSolve();
    else if (!$('#notation').hidden) closeNotation();
    else if (!$('#settings').hidden) { setLayer($('#settings'), false); $('#btnSettings').setAttribute('aria-expanded', 'false'); $('#btnSettings').focus(); }
  });
  on('#btHelpClose', 'click', () => { $('#btHelp').hidden = true; });
  on('#optInspect', 'change', e => { store.settings.inspection = e.target.checked; save(); });
  on('#btnNewScramble', 'click', () => newScramble());
  on('#btnSqNext', 'click', () => { genSeq(); render(); });
  on('#btnSqRepeat', 'click', () => { if (!lastSeq) { toast('Finish a sequence first'); return; } genSeq(true); render(); });
  on('#optSqGuide', 'change', e => { store.seq.guide = e.target.checked; save(); render(); });
  on('#optSqShow', 'change', e => { store.seq.show = e.target.checked; save(); render(); });
  on('#optSqAlgs', 'change', e => { store.seq.algs = e.target.checked; save(); render(); });
  on('#optSqWeak', 'change', e => { store.seq.weak = e.target.checked; save(); if (SQ && SQ.phase === 'scramble') genSeq(); render(); });
  document.addEventListener('toggle', e => { const d = e.target; if (d.matches && d.matches('details[data-pool]')) store.seq.open = d.open ? d.dataset.pool : (store.seq.open === d.dataset.pool ? null : store.seq.open); }, true);
  on('#btnClearTimes', 'click', () => { if (confirm('Delete all speed solve times? Finished path milestones stay finished.')) { store.speed.times = []; lastSpeed = null; save(); render(); } });

  if (!navigator.bluetooth) $('#btNote').hidden = false;
  else autoConnect();
  checkPathProgress();
  if (store.settings.view === 'path') { D = pickNext() ? buildDrill(pickNext()) : null; render(); } else
  if (store.settings.view === 'speed') { D = pickNext() ? buildDrill(pickNext()) : null; newScramble(); } else
  if (store.settings.view === 'versus') { D = pickNext() ? buildDrill(pickNext()) : null; render(); } else
  if (store.settings.view === 'seq') { D = pickNext() ? buildDrill(pickNext()) : null; genSeq(); render(); } else nextDrill();

  // exposed for debugging and tests
  window.cubelab = { onMove, T, get D() { return D; }, resetSolved, nextDrill, findCase, store, onBytes, get SP() { return SP; }, get VS() { return VS; }, get SQ() { return SQ; }, cubeMacs, ganState, get GC() { return GC; }, connect, disconnect, autoConnect, confetti, get RQ() { return RQ; }, genRecog, recogAnswer, identifyOLL, identifyPLL, genSeq, setView, vsStart, BOTS, crossLen, pairInfo, predictFor, newScramble };
})();
