/* Two-phase cube solver (Kociemba's method), used to turn any cube state into a short scramble.
   Everything is derived from cube.js (sticker layout and face turns), so it can't drift from the app.
   Phase 1 brings the cube into <U, D, R2, L2, F2, B2>; phase 2 solves it using only those moves.
   Tables (~8 MB) are built on first use, in roughly half a second. */
(function (root) {
  'use strict';
  const C = root.Cube;
  const faceOf = i => Math.floor(i / 9);
  const CP = C.CUBIES.filter(c => c.stickers.length === 3).map(c => c.stickers);   // corner positions
  const EP = C.CUBIES.filter(c => c.stickers.length === 2).map(c => c.stickers);   // edge positions
  const homeKey = st => st.map(faceOf).sort().join();
  const CKEY = CP.map(homeKey), EKEY = EP.map(homeKey);
  const isUD = f => f === 0 || f === 3, isFB = f => f === 2 || f === 5;
  const E_POS = EP.map((s, i) => s.every(x => !isUD(faceOf(x))) ? i : -1).filter(i => i >= 0);   // equator slice
  const UD_POS = EP.map((_, i) => i).filter(i => !E_POS.includes(i));

  // Cube state (54 colours) → pieces and orientations. Orientation = which sticker slot of the
  // position holds the piece's reference colour (U/D for corners; U/D, else F/B for edges).
  function toCubies(st) {
    const cp = [], co = [], ep = [], eo = [];
    CP.forEach((s, p) => {
      const cols = s.map(i => st[i]);
      cp[p] = CKEY.indexOf(cols.slice().sort().join());
      co[p] = cols.findIndex(isUD);
    });
    EP.forEach((s, p) => {
      const cols = s.map(i => st[i]);
      ep[p] = EKEY.indexOf(cols.slice().sort().join());
      const r = cols.findIndex(isUD);
      eo[p] = r >= 0 ? r : cols.findIndex(isFB);
    });
    return { cp, co, ep, eo };
  }

  // Per move: where each position's piece comes from, and how its sticker slots map.
  const MOVES = [];
  for (let f = 0; f < 6; f++) for (let n = 1; n <= 3; n++) MOVES.push({ f, n });
  const where = new Map();
  CP.forEach((s, p) => s.forEach((x, j) => where.set(x, [p, j])));
  EP.forEach((s, p) => s.forEach((x, j) => where.set(x, [p, j])));
  const ME = MOVES.map(m => {
    const lab = C.applyMoves(Array.from({ length: 54 }, (_, i) => i), [m]);
    const mk = P => P.map(s => {
      const sig = [];
      let src = -1;
      s.forEach((x, j) => { const [q, jj] = where.get(lab[x]); src = q; sig[jj] = j; });
      return { src, sig };
    });
    return { c: mk(CP), e: mk(EP) };
  });
  function applyCubies(cb, mi) {
    const M = ME[mi];
    return {
      cp: M.c.map(t => cb.cp[t.src]), co: M.c.map(t => t.sig[cb.co[t.src]]),
      ep: M.e.map(t => cb.ep[t.src]), eo: M.e.map(t => t.sig[cb.eo[t.src]]),
    };
  }

  // ---- coordinates
  const P3 = [1, 3, 9, 27, 81, 243, 729, 2187];
  const twistOf = co => co.reduce((a, v, p) => a + v * P3[p], 0);
  const flipOf = eo => eo.reduce((a, v, p) => a + (v << p), 0);
  const COMB = [], COMB_IDX = new Int16Array(4096).fill(-1);
  for (let m = 0; m < 4096; m++) { let b = 0; for (let x = m; x; x &= x - 1) b++; if (b === 4) { COMB_IDX[m] = COMB.length; COMB.push(m); } }
  const E_SET = new Set(E_POS.map(p => EKEY[p]));
  const isEPiece = id => E_SET.has(EKEY[id]);
  const sliceOf = ep => COMB_IDX[ep.reduce((a, id, p) => a | (isEPiece(id) ? 1 << p : 0), 0)];
  const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
  function rank(a) { let r = 0; const n = a.length; for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++; r += c * FACT[n - 1 - i]; } return r; }
  function unrank(r, n) { const pool = [...Array(n).keys()], out = []; for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i], k = Math.floor(r / f); r %= f; out.push(pool.splice(k, 1)[0]); } return out; }
  const UD_ID = new Map(UD_POS.map((p, i) => [p, i])), E_ID = new Map(E_POS.map((p, i) => [p, i]));
  const cpermOf = cp => rank(cp);
  const epermOf = ep => rank(UD_POS.map(p => UD_ID.get(ep[p])));
  const spermOf = ep => rank(E_POS.map(p => E_ID.get(ep[p])));

  const SOLVED = toCubies(C.solved());
  const GOAL = { tw: twistOf(SOLVED.co), fl: flipOf(SOLVED.eo), sl: sliceOf(SOLVED.ep) };
  const G1 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];          // U U2 U' D D2 D' R2 F2 L2 B2 (move indices f*3+n-1)
  const NSL = 495;

  let T = null;
  function build() {
    if (T) return T;
    const t0 = performance.now();
    // phase-1 move tables
    const twM = new Uint16Array(6561 * 18), flM = new Uint16Array(4096 * 18), slM = new Uint16Array(NSL * 18);
    for (let t = 0; t < 6561; t++) {
      const co = []; for (let p = 0, x = t; p < 8; p++, x = Math.floor(x / 3)) co.push(x % 3);
      for (let m = 0; m < 18; m++) twM[t * 18 + m] = twistOf(ME[m].c.map(k => k.sig[co[k.src]]));
    }
    for (let t = 0; t < 4096; t++) {
      const eo = []; for (let p = 0; p < 12; p++) eo.push((t >> p) & 1);
      for (let m = 0; m < 18; m++) flM[t * 18 + m] = flipOf(ME[m].e.map(k => k.sig[eo[k.src]]));
    }
    for (let s = 0; s < NSL; s++) {
      const occ = COMB[s];
      for (let m = 0; m < 18; m++) slM[s * 18 + m] = COMB_IDX[ME[m].e.reduce((a, k, p) => a | (((occ >> k.src) & 1) << p), 0)];
    }
    // phase-2 move tables (G1 moves only)
    const cpM = new Uint16Array(40320 * 10), epM = new Uint16Array(40320 * 10), spM = new Uint8Array(24 * 10);
    for (let r = 0; r < 40320; r++) {
      const cp = unrank(r, 8);
      const ud = unrank(r, 8), ep = new Array(12).fill(0);
      UD_POS.forEach((p, i) => { ep[p] = UD_POS[ud[i]]; });
      E_POS.forEach(p => { ep[p] = p; });
      G1.forEach((m, k) => {
        cpM[r * 10 + k] = rank(ME[m].c.map(t => cp[t.src]));
        epM[r * 10 + k] = epermOf(ME[m].e.map(t => ep[t.src]));
      });
    }
    for (let r = 0; r < 24; r++) {
      const e4 = unrank(r, 4), ep = UD_POS.slice(); const full = new Array(12);
      UD_POS.forEach(p => { full[p] = p; }); E_POS.forEach((p, i) => { full[p] = E_POS[e4[i]]; });
      G1.forEach((m, k) => { spM[r * 10 + k] = spermOf(ME[m].e.map(t => full[t.src])); });
    }
    // pruning tables: breadth-first distance to the goal for coordinate pairs
    function prune(nA, nB, mA, mB, nm, goalA, goalB) {
      const tab = new Uint8Array(nA * nB).fill(255);
      tab[goalA * nB + goalB] = 0;
      let filled = 1;
      for (let d = 0; filled < nA * nB && d < 20; d++) {
        let added = 0;
        for (let i = 0; i < tab.length; i++) {
          if (tab[i] !== d) continue;
          const a = Math.floor(i / nB), b = i % nB;
          for (let m = 0; m < nm; m++) {
            const j = mA[a * nm + m] * nB + mB[b * nm + m];
            if (tab[j] === 255) { tab[j] = d + 1; added++; }
          }
        }
        if (!added) break;
        filled += added;
      }
      return tab;
    }
    const pTS = prune(6561, NSL, twM, slM, 18, GOAL.tw, GOAL.sl);
    const pFS = prune(4096, NSL, flM, slM, 18, GOAL.fl, GOAL.sl);
    const pCS = prune(40320, 24, cpM, spM, 10, 0, 0);
    const pES = prune(40320, 24, epM, spM, 10, 0, 0);
    T = { twM, flM, slM, cpM, epM, spM, pTS, pFS, pCS, pES, ms: Math.round(performance.now() - t0) };
    return T;
  }

  const faceOfMove = m => Math.floor(m / 3);
  const OPP = [3, 4, 5, 0, 1, 2];
  // Skip a move on the same face as the last, and fix the order of opposite faces.
  const allowed = (m, last) => last < 0 || (faceOfMove(m) !== faceOfMove(last) && !(OPP[faceOfMove(m)] === faceOfMove(last) && faceOfMove(m) < faceOfMove(last)));

  // Solve a cube state: returns moves taking it to solved, as [{f, n}], aiming for maxLen or fewer.
  function solve(state, opts = {}) {
    const { maxLen = 21, ms = 300 } = opts;
    build();
    const cb0 = toCubies(state);
    if (cb0.cp.includes(-1) || cb0.ep.includes(-1)) throw new Error('invalid cube state');
    const t0 = performance.now();
    let best = null;
    const p1 = [], p2 = [];
    const h1 = (tw, fl, sl) => Math.max(T.pTS[tw * NSL + sl], T.pFS[fl * NSL + sl]);
    function phase2(cp, ep, sp, depth, last, limit) {
      if (depth === 0) return cp === 0 && ep === 0 && sp === 0;
      for (let k = 0; k < 10; k++) {
        const m = G1[k];
        if (!allowed(m, last)) continue;
        const c2 = T.cpM[cp * 10 + k], e2 = T.epM[ep * 10 + k], s2 = T.spM[sp * 10 + k];
        if (Math.max(T.pCS[c2 * 24 + s2], T.pES[e2 * 24 + s2]) >= depth) continue;
        p2.push(m);
        if (phase2(c2, e2, s2, depth - 1, m, limit)) return true;
        p2.pop();
      }
      return false;
    }
    function atG1() {
      // Run phase 2 from the state phase 1 reached.
      let cb = cb0;
      for (const m of p1) cb = applyCubies(cb, m);
      const cp = cpermOf(cb.cp), ep = epermOf(cb.ep), sp = spermOf(cb.ep);
      const room = (best ? best.length - 1 : maxLen + 4) - p1.length;
      const last = p1.length ? p1[p1.length - 1] : -1;
      for (let d = Math.max(T.pCS[cp * 24 + sp], T.pES[ep * 24 + sp]); d <= Math.min(room, 18); d++) {
        p2.length = 0;
        if (phase2(cp, ep, sp, d, last, d)) { best = p1.concat(p2); return true; }
      }
      return false;
    }
    let stop = false;
    function phase1(tw, fl, sl, depth, last) {
      if (stop) return;
      if (depth === 0) {
        if (tw === GOAL.tw && fl === GOAL.fl && sl === GOAL.sl) {
          // A phase-1 path ending in a phase-2 move is a longer copy of a shorter one
          if (last >= 0 && G1.includes(last) && p1.length) return;
          atG1();
          if (best && (best.length <= maxLen || performance.now() - t0 > ms)) stop = true;
        }
        return;
      }
      for (let m = 0; m < 18; m++) {
        if (!allowed(m, last)) continue;
        const t2 = T.twM[tw * 18 + m], f2 = T.flM[fl * 18 + m], s2 = T.slM[sl * 18 + m];
        if (h1(t2, f2, s2) >= depth) continue;
        p1.push(m);
        phase1(t2, f2, s2, depth - 1, m);
        p1.pop();
        if (stop) return;
      }
      if (performance.now() - t0 > ms && best) stop = true;
    }
    const tw = twistOf(cb0.co), fl = flipOf(cb0.eo), sl = sliceOf(cb0.ep);
    for (let d = h1(tw, fl, sl); d <= 14 && !stop; d++) phase1(tw, fl, sl, d, -1);
    if (!best) throw new Error('no solution found');
    return best.map(m => MOVES[m]);
  }
  // A scramble for a state: the inverse of its solution.
  const scrambleFor = (state, opts) => C.invert(solve(state, opts));

  root.Solver = { solve, scrambleFor, build, get tableMs() { return T && T.ms; } };
})(typeof window !== 'undefined' ? window : globalThis);
