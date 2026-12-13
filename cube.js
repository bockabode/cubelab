// Cube engine: 54-sticker model with fixed centres (the frame a smart cube reports in).
// Faces: 0 U, 1 R, 2 F, 3 D, 4 L, 5 B. Sticker index = face*9 + row*3 + col.
(function (root) {
  'use strict';
  const FACES = 'URFDLB';
  const AXIS_OF = [0, 1, 2, 0, 1, 2];          // U/D -> y, R/L -> x, F/B -> z
  const OPP = [3, 4, 5, 0, 1, 2];
  const N = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
  const RIGHT = [[1,0,0],[0,0,-1],[1,0,0],[1,0,0],[0,0,1],[-1,0,0]];
  const DOWN  = [[0,0,1],[0,-1,0],[0,-1,0],[0,0,-1],[0,-1,0],[0,-1,0]];

  const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
  const mul = (a, k) => [a[0]*k, a[1]*k, a[2]*k];
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const key = (p, n) => p.join(',') + '|' + n.join(',');

  const STICKERS = [];
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    STICKERS.push({ pos: add(add(N[f], mul(RIGHT[f], c-1)), mul(DOWN[f], r-1)), n: N[f] });
  }
  const INDEX = new Map(STICKERS.map((s, i) => [key(s.pos, s.n), i]));
  // Physical pieces: stickers grouped by cubie position (centres have 1, edges 2, corners 3).
  const CUBIES = [...STICKERS.reduce((m, s, i) => {
    const k = s.pos.join(',');
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(i);
    return m;
  }, new Map()).values()].map(stickers => ({ stickers }));

  // Clockwise quarter turn (looking at the face from outside) about axis a.
  const rotCW = (v, a) => add(mul(cross(a, v), -1), mul(a, dot(a, v)));

  // perm[i] = destination index of the sticker at i
  function makePerm(axis, layerTest) {
    const perm = new Array(54);
    STICKERS.forEach((s, i) => {
      if (layerTest(dot(s.pos, axis))) perm[i] = INDEX.get(key(rotCW(s.pos, axis), rotCW(s.n, axis)));
      else perm[i] = i;
    });
    return perm;
  }
  // Face turns (fixed-centre frame), one quarter turn clockwise each.
  const FACE_PERM = N.map(a => makePerm(a, d => d === 1));
  function applyPerm(state, perm, times) {
    let s = state;
    for (let t = 0; t < times; t++) {
      const out = new Array(54);
      for (let i = 0; i < 54; i++) out[perm[i]] = s[i];
      s = out;
    }
    return s;
  }

  const solved = () => Array.from({ length: 54 }, (_, i) => Math.floor(i / 9));
  // A move is {f: face 0..5, n: 1|2|3 quarter turns clockwise}.
  function applyMoves(state, moves) {
    let s = state;
    for (const m of moves) s = applyPerm(s, FACE_PERM[m.f], ((m.n % 4) + 4) % 4);
    return s;
  }
  const isSolved = s => s.every((v, i) => v === s[Math.floor(i / 9) * 9 + 4]);
  const sameState = (a, b) => a.every((v, i) => v === b[i]);

  // ---- Notation parsing --------------------------------------------------
  // Converts an algorithm (with wide moves, slices and rotations) into
  // fixed-centre face moves. orient[f] = home face currently sitting at position f.
  function rotateOrient(o, rot, times) {
    // rot: 'x' (like R), 'y' (like U), 'z' (like F)
    let cur = o.slice();
    for (let t = 0; t < ((times % 4) + 4) % 4; t++) {
      const p = cur.slice();
      if (rot === 'x') { p[0] = cur[2]; p[2] = cur[3]; p[3] = cur[5]; p[5] = cur[0]; }
      if (rot === 'y') { p[2] = cur[1]; p[4] = cur[2]; p[5] = cur[4]; p[1] = cur[5]; }
      if (rot === 'z') { p[1] = cur[0]; p[3] = cur[1]; p[4] = cur[3]; p[0] = cur[4]; }
      cur = p;
    }
    return cur;
  }
  const FACE_ROT = { U: ['y', 1], D: ['y', -1], R: ['x', 1], L: ['x', -1], F: ['z', 1], B: ['z', -1] };

  function tokenize(alg) {
    const clean = alg.replace(/[’`´‘]/g, "'").replace(/[()\[\]{},]/g, ' ');
    const re = /([URFDLBurfdlbMESxyz])(w?)(\d*)('?)/g;
    const out = []; let m;
    while ((m = re.exec(clean))) {
      let n = m[3] ? parseInt(m[3], 10) : 1;
      if (m[4]) n = -n;
      out.push({ text: m[0], base: m[1], wide: !!m[2], n });
    }
    return out;
  }

  // Returns { tokens: [{text, groupEnd}], moves: [{f,n}], orients: [...], groups }
  function compile(alg) {
    const tokens = tokenize(alg);
    let o = [0, 1, 2, 3, 4, 5];
    const moves = [];
    const tokOut = [];
    const emit = (posFace, n) => moves.push({ f: o[posFace], n: ((n % 4) + 4) % 4 });
    for (const t of tokens) {
      const b = t.base, n = t.n;
      const upper = b.toUpperCase();
      if ('xyz'.includes(b)) {
        o = rotateOrient(o, b, n);
      } else if (b === 'M' || b === 'E' || b === 'S') {
        // M = R L' x'   E = U D' y'   S = F' B z
        if (b === 'M') { emit(1, n); emit(4, -n); o = rotateOrient(o, 'x', -n); }
        if (b === 'E') { emit(0, n); emit(3, -n); o = rotateOrient(o, 'y', -n); }
        if (b === 'S') { emit(2, -n); emit(5, n); o = rotateOrient(o, 'z', n); }
      } else if (t.wide || b !== upper) {
        const f = FACES.indexOf(upper);
        emit(OPP[f], n);
        const [r, d] = FACE_ROT[upper];
        o = rotateOrient(o, r, d * n);
      } else {
        emit(FACES.indexOf(b), n);
      }
      tokOut.push({ text: t.text, moveEnd: moves.length, orient: o.slice() });
    }
    return { tokens: tokOut, moves: moves.filter(m => m.n !== 0) , rawMoves: moves };
  }

  const invert = moves => moves.slice().reverse().map(m => ({ f: m.f, n: (4 - m.n) % 4 }));

  // Merge consecutive same-axis moves, cancel, repeat until stable.
  function simplify(moves) {
    let cur = moves.filter(m => m.n % 4 !== 0).map(m => ({ f: m.f, n: ((m.n % 4) + 4) % 4 }));
    for (;;) {
      const out = [];
      let i = 0;
      while (i < cur.length) {
        const ax = AXIS_OF[cur[i].f];
        const amt = {};
        let j = i;
        while (j < cur.length && AXIS_OF[cur[j].f] === ax) { amt[cur[j].f] = ((amt[cur[j].f] || 0) + cur[j].n) % 4; j++; }
        for (const f of [0, 1, 2, 3, 4, 5]) if (amt[f]) out.push({ f, n: amt[f] });
        i = j;
      }
      if (out.length === cur.length && out.every((m, k) => m.f === cur[k].f && m.n === cur[k].n)) return out;
      cur = out;
    }
  }
  // Split a canonical move list into same-axis groups.
  function groups(moves) {
    const g = [];
    for (const m of moves) {
      const last = g[g.length - 1];
      if (last && AXIS_OF[last[0].f] === AXIS_OF[m.f]) last.push(m); else g.push([m]);
    }
    return g.map(gr => simplify(gr));
  }
  const groupKey = gr => gr.map(m => m.f + ':' + m.n).join(',');

  // Render home-frame moves as notation in a frame where orient[pos] = home face.
  function fmt(moves, orient) {
    const o = orient || [0, 1, 2, 3, 4, 5];
    return moves.map(m => FACES[o.indexOf(m.f)] + ['', '', '2', "'"][m.n]).join(' ');
  }

  // Count quarter turns (HTM-ish metric helpers)
  const htm = moves => simplify(moves).length;

  root.Cube = {
    FACES, AXIS_OF, OPP, solved, applyMoves, isSolved, sameState, compile, invert, simplify,
    groups, groupKey, fmt, htm, tokenize, FACE_PERM, applyPerm, CUBIES, STICKERS, N, rotCW,
  };
})(typeof window !== 'undefined' ? window : globalThis);
