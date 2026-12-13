/* GAN smart cube support, second-generation protocol (GAN356 i Carry / i Carry S / i3, Mini ui, 12 ui,
   Monster Go 3Ai). Protocol details follow the MIT-licensed gan-web-bluetooth library by Andy Fedotov
   (github.com/afedotov/gan-web-bluetooth); this is an independent implementation with no dependencies.
   Messages are AES-128 encrypted with a key salted by the cube's Bluetooth address. */
(function (root) {
  'use strict';

  // ---- AES-128 (single blocks; CBC with a fixed IV is done by the caller)
  const S = new Uint8Array(256), SI = new Uint8Array(256);
  {
    const rotl = (x, s) => ((x << s) | (x >> (8 - s))) & 0xff;
    let p = 1, q = 1;
    do {
      p = (p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;                // p × 3
      q = (q ^ (q << 1)) & 0xff; q = (q ^ (q << 2)) & 0xff; q = (q ^ (q << 4)) & 0xff; if (q & 0x80) q ^= 0x09;   // q ÷ 3
      S[p] = q ^ rotl(q, 1) ^ rotl(q, 2) ^ rotl(q, 3) ^ rotl(q, 4) ^ 0x63;
    } while (p !== 1);
    S[0] = 0x63;
    for (let i = 0; i < 256; i++) SI[S[i]] = i;
  }
  const xt = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
  const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xt(a); b >>= 1; } return r; };
  function expandKey(key) {
    const w = new Uint8Array(176); w.set(key);
    let rcon = 1;
    for (let i = 16; i < 176; i += 4) {
      let t = w.slice(i - 4, i);
      if (i % 16 === 0) { t = [S[t[1]] ^ rcon, S[t[2]], S[t[3]], S[t[0]]]; rcon = xt(rcon); }
      for (let k = 0; k < 4; k++) w[i + k] = w[i - 16 + k] ^ t[k];
    }
    return w;
  }
  function encryptBlock(rk, b) {
    let s = b.map((v, i) => v ^ rk[i]);
    for (let r = 1; r <= 10; r++) {
      const t = new Uint8Array(16);
      for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) t[c * 4 + k] = S[s[((c + k) % 4) * 4 + k]];   // SubBytes + ShiftRows
      if (r < 10) for (let c = 0; c < 4; c++) {                                                          // MixColumns
        const [a0, a1, a2, a3] = t.slice(c * 4, c * 4 + 4);
        t[c * 4] = xt(a0) ^ xt(a1) ^ a1 ^ a2 ^ a3;
        t[c * 4 + 1] = a0 ^ xt(a1) ^ xt(a2) ^ a2 ^ a3;
        t[c * 4 + 2] = a0 ^ a1 ^ xt(a2) ^ xt(a3) ^ a3;
        t[c * 4 + 3] = xt(a0) ^ a0 ^ a1 ^ a2 ^ xt(a3);
      }
      s = t.map((v, i) => v ^ rk[r * 16 + i]);
    }
    return s;
  }
  function decryptBlock(rk, b) {
    let s = b.map((v, i) => v ^ rk[160 + i]);
    for (let r = 9; r >= 0; r--) {
      const t = new Uint8Array(16);
      for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) t[c * 4 + k] = SI[s[((c - k + 4) % 4) * 4 + k]];   // InvShiftRows + InvSubBytes
      for (let i = 0; i < 16; i++) t[i] ^= rk[r * 16 + i];
      if (r > 0) for (let c = 0; c < 4; c++) {                                                           // InvMixColumns
        const [a0, a1, a2, a3] = t.slice(c * 4, c * 4 + 4);
        t[c * 4] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9);
        t[c * 4 + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13);
        t[c * 4 + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11);
        t[c * 4 + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14);
      }
      s = t;
    }
    return s;
  }
  // FIPS-197 test vector, checked once at load
  const hex = a => Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
  const AES_OK = hex(encryptBlock(expandKey(new Uint8Array(16).map((_, i) => i)), new Uint8Array([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff])))
    === '69c4e0d86a7b0430d8cdb78070b4c55a';

  // ---- GAN constants
  const SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dc4179';
  const CMD = '28be4a4a-cd67-11e9-a32f-2a2ae2dbcce4';     // write
  const STATE = '28be4cb6-cd67-11e9-a32f-2a2ae2dbcce4';   // notify
  const KEYS = [
    { key: [0x01, 0x02, 0x42, 0x28, 0x31, 0x91, 0x16, 0x07, 0x20, 0x05, 0x18, 0x54, 0x42, 0x11, 0x12, 0x53],
      iv: [0x11, 0x03, 0x32, 0x28, 0x21, 0x01, 0x76, 0x27, 0x20, 0x95, 0x78, 0x14, 0x32, 0x12, 0x02, 0x43] },
    { key: [0x05, 0x12, 0x02, 0x45, 0x02, 0x01, 0x29, 0x56, 0x12, 0x78, 0x12, 0x76, 0x81, 0x01, 0x08, 0x03],      // MoYu AI 2023 ("AiCube")
      iv: [0x01, 0x44, 0x28, 0x06, 0x86, 0x21, 0x22, 0x28, 0x51, 0x05, 0x08, 0x31, 0x82, 0x02, 0x21, 0x06] },
  ];
  const NEWER_SERVICES = ['8653000a-43e6-47b7-9cb0-5fc21d4ae340', '00000010-0000-fff7-fff6-fff5fff4fff0'];   // Gen3, Gen4
  const CIC_LIST = Array.from({ length: 256 }, (_, i) => (i << 8) | 0x01);   // manufacturer ids 0x0001 … 0xFF01
  const NAME_RE = /^(GAN|MG|AiCube)/i;
  const FACE_COLOR = [2, 4, 1, 3, 5, 0];   // GAN faces U R F D L B → app colours (white, red, green, yellow, orange, blue)

  const MAC_RE = /^([0-9a-f]{2}[:\-\s]?){5}[0-9a-f]{2}$/i;
  const normMac = m => { const h = String(m || '').replace(/[^0-9a-f]/gi, '').toUpperCase(); return h.length === 12 ? h.match(/../g).join(':') : null; };

  // The cube's address, from its advertisement: the last 6 of the first 9 manufacturer-data bytes, reversed
  function macFromAdvert(ev) {
    const md = ev && ev.manufacturerData;
    if (!md) return null;
    for (const id of CIC_LIST) {
      if (!md.has(id)) continue;
      const dv = md.get(id), b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength).slice(0, 9);
      if (b.length < 9) continue;
      const out = [];
      for (let i = 1; i <= 6; i++) out.push(b[b.length - i].toString(16).padStart(2, '0').toUpperCase());
      return out.join(':');
    }
    return null;
  }

  function makeCodec(mac, deviceName) {
    const base = KEYS[/^AiCube/.test(deviceName || '') ? 1 : 0];
    const salt = normMac(mac).split(':').map(x => parseInt(x, 16)).reverse();
    const key = base.key.slice(), iv = base.iv.slice();
    for (let i = 0; i < 6; i++) { key[i] = (key[i] + salt[i]) % 0xff; iv[i] = (iv[i] + salt[i]) % 0xff; }
    const rk = expandKey(key);
    const encChunk = (buf, off) => { const blk = buf.slice(off, off + 16).map((v, i) => v ^ iv[i]); buf.set(encryptBlock(rk, blk), off); };
    const decChunk = (buf, off) => { const blk = decryptBlock(rk, buf.slice(off, off + 16)); buf.set(blk.map((v, i) => v ^ iv[i]), off); };
    return {
      encrypt(data) { const b = Uint8Array.from(data); encChunk(b, 0); if (b.length > 16) encChunk(b, b.length - 16); return b; },
      decrypt(data) { const b = Uint8Array.from(data); if (b.length > 16) decChunk(b, b.length - 16); decChunk(b, 0); return b; },
    };
  }

  // Bits are read most-significant first from the start of the message
  const bits = (m, start, len) => { let v = 0; for (let i = 0; i < len; i++) { const p = start + i; v = (v << 1) | ((m[p >> 3] >> (7 - (p & 7))) & 1); } return v; };
  const command = type => { const m = new Uint8Array(20); m[0] = type; return m; };
  const REQ = { facelets: 0x04, hardware: 0x05, battery: 0x09 };

  // Parse one decrypted message. st keeps the move serial between messages: { lastSerial: -1 }
  function parse(m, st) {
    const type = bits(m, 0, 4);
    if (type === 0x02) {                                  // moves: up to 7 recent, newest first
      if (st.lastSerial < 0) return { type: 'moves', moves: [] };
      const serial = bits(m, 4, 8), diff = Math.min((serial - st.lastSerial) & 0xff, 7);
      st.lastSerial = serial;
      const moves = [];
      for (let i = diff - 1; i >= 0; i--) {
        const face = bits(m, 12 + 5 * i, 4), dir = bits(m, 16 + 5 * i, 1);
        if (face > 5) return { type: 'invalid' };
        moves.push({ face, dir, color: FACE_COLOR[face] });
      }
      return { type: 'moves', moves };
    }
    if (type === 0x04) {                                  // facelets: piece permutation and orientation
      const serial = bits(m, 4, 8);
      if (st.lastSerial < 0) st.lastSerial = serial;
      const cp = [], co = [], ep = [], eo = [];
      for (let i = 0; i < 7; i++) { cp.push(bits(m, 12 + 3 * i, 3)); co.push(bits(m, 33 + 2 * i, 2)); }
      cp.push(28 - cp.reduce((a, b) => a + b, 0)); co.push((3 - co.reduce((a, b) => a + b, 0) % 3) % 3);
      for (let i = 0; i < 11; i++) { ep.push(bits(m, 47 + 4 * i, 4)); eo.push(bits(m, 91 + i, 1)); }
      ep.push(66 - ep.reduce((a, b) => a + b, 0)); eo.push((2 - eo.reduce((a, b) => a + b, 0) % 2) % 2);
      const valid = new Set(cp).size === 8 && cp.every(x => x >= 0 && x < 8) && new Set(ep).size === 12 && ep.every(x => x >= 0 && x < 12) && co.every(x => x < 3);
      if (!valid) return { type: 'invalid' };
      const solved = cp.every((x, i) => x === i) && ep.every((x, i) => x === i) && co.every(x => !x) && eo.every(x => !x);
      return { type: 'facelets', solved, serial, cp, co, ep, eo };
    }
    if (type === 0x09) return { type: 'battery', level: Math.min(100, bits(m, 8, 8)) };
    if (type === 0x05) {
      let name = ''; for (let i = 0; i < 8; i++) { const c = bits(m, 40 + 8 * i, 8); if (c) name += String.fromCharCode(c); }
      return { type: 'hardware', name: name.trim(), hw: `${bits(m, 8, 8)}.${bits(m, 16, 8)}`, sw: `${bits(m, 24, 8)}.${bits(m, 32, 8)}` };
    }
    if (type === 0x0d) return { type: 'disconnect' };
    if (type === 0x01) return { type: 'gyro' };
    return { type: 'invalid' };
  }


  // ---- 4th generation (GAN356 i Carry E, GAN12 ui Maglev, …): byte 0 = event type, byte 1 = data length
  const GEN4 = { SERVICE: '00000010-0000-fff7-fff6-fff5fff4fff0', CMD: '0000fff5-0000-1000-8000-00805f9b34fb', STATE: '0000fff6-0000-1000-8000-00805f9b34fb' };
  const pad20 = a => { const m = new Uint8Array(20); m.set(a); return m; };
  const CMD4 = { facelets: () => pad20([0xdd, 0x04, 0x00, 0xed, 0x00, 0x00]), battery: () => pad20([0xdd, 0x04, 0x00, 0xef, 0x00, 0x00]) };
  function history4(serial, count) {
    if (serial % 2 === 0) serial = (serial - 1) & 0xff;
    if (count % 2 === 1) count++;
    count = Math.min(count, serial + 1);
    return pad20([0xd1, 0x04, serial, 0, count, 0]);
  }
  const le16 = (m, byte) => m[byte] | (m[byte + 1] << 8);
  const MOVE4_CODES = [2, 32, 8, 1, 16, 4], HIST4_CODES = [1, 5, 3, 0, 4, 2];
  const gap = (from, to) => (to - from) & 0xff;
  // st: { lastSerial: -1, buf: [] }. Moves are only released in serial order; a gap asks the cube for its history.
  function release4(st) {
    const out = [];
    let request = null;
    st.buf.sort((a, b) => gap(st.lastSerial, a.serial) - gap(st.lastSerial, b.serial));
    while (st.buf.length) {
      const d = gap(st.lastSerial, st.buf[0].serial);
      if (d === 0 || d > 200) { st.buf.shift(); continue; }       // already have it / stale
      if (d > 1) { request = history4(st.buf[0].serial, d); break; }
      const mv = st.buf.shift(); st.lastSerial = mv.serial; out.push(mv);
    }
    if (st.buf.length > 16) { st.buf = []; st.lastSerial = -1; return { type: 'moves', moves: out, lost: true }; }
    return { type: 'moves', moves: out, request };
  }
  // Give up on a missing turn: jump over the gap and release what was waiting
  function skipGap4(st) {
    if (!st.buf.length) return { type: 'moves', moves: [] };
    st.buf.sort((x, y) => gap(st.lastSerial, x.serial) - gap(st.lastSerial, y.serial));
    st.lastSerial = (st.buf[0].serial - 1) & 0xff;
    return release4(st);
  }
  function parse4(m, st) {
    const type = m[0], len = m[1];
    const mk = (face, dir, serial) => ({ face, dir, serial, color: FACE_COLOR[face] });
    if (type === 0x01) {                                  // one live move
      if (st.lastSerial < 0) return { type: 'moves', moves: [] };
      const face = MOVE4_CODES.indexOf(bits(m, 66, 6)), dir = bits(m, 64, 2);
      if (face < 0 || dir > 1) return { type: 'invalid' };
      const serial = le16(m, 6) & 0xff;
      st.cur = serial;
      if (!st.buf.some(x => x.serial === serial)) st.buf.push(mk(face, dir, serial));
      return release4(st);
    }
    if (type === 0xd1) {                                  // move history, newest first
      if (st.lastSerial < 0) return { type: 'moves', moves: [] };
      const start = bits(m, 16, 8), count = (len - 1) * 2;
      for (let i = 0; i < count; i++) {
        const face = HIST4_CODES.indexOf(bits(m, 24 + 4 * i, 3)), dir = bits(m, 27 + 4 * i, 1);
        const serial = (start - i) & 0xff, d = gap(st.lastSerial, serial);
        const newest = st.cur == null ? st.lastSerial : st.cur;       // never past the cube's latest turn
        if (face < 0 || d === 0 || d > gap(st.lastSerial, newest) || st.buf.some(x => x.serial === serial)) continue;
        st.buf.push(mk(face, dir, serial));
      }
      const r = release4(st); r.request = null; return r;   // never chain history requests
    }
    if (type === 0xed) {                                  // facelets
      const serial = le16(m, 2) & 0xff;
      if (st.lastSerial < 0) { st.lastSerial = serial; st.buf = []; }
      st.cur = serial;
      const cp = [], co = [], ep = [], eo = [];
      for (let i = 0; i < 7; i++) { cp.push(bits(m, 32 + 3 * i, 3)); co.push(bits(m, 53 + 2 * i, 2)); }
      cp.push(28 - cp.reduce((a, b) => a + b, 0)); co.push((3 - co.reduce((a, b) => a + b, 0) % 3) % 3);
      for (let i = 0; i < 11; i++) { ep.push(bits(m, 69 + 4 * i, 4)); eo.push(bits(m, 113 + i, 1)); }
      ep.push(66 - ep.reduce((a, b) => a + b, 0)); eo.push((2 - eo.reduce((a, b) => a + b, 0) % 2) % 2);
      const valid = new Set(cp).size === 8 && cp.every(x => x >= 0 && x < 8) && new Set(ep).size === 12 && ep.every(x => x >= 0 && x < 12) && co.every(x => x < 3);
      if (!valid) return { type: 'invalid' };
      // the cube is ahead of us with no move in flight: ask for what we missed
      let request = null;
      const d = gap(st.lastSerial, serial);
      if (d > 0 && d < 200 && !st.buf.length && serial !== 0) request = history4((serial + 1) & 0xff, d + 1);
      const solved = cp.every((x, i) => x === i) && ep.every((x, i) => x === i) && co.every(x => !x) && eo.every(x => !x);
      return { type: 'facelets', solved, serial, request, cp, co, ep, eo };
    }
    if (type === 0xef) return { type: 'battery', level: Math.min(100, m[2 + len - 1] ?? 0) };
    if (type === 0xea) return { type: 'disconnect' };
    if (type === 0xec || (type >= 0xfa && type <= 0xfe)) return { type: 'info' };
    return { type: 'invalid' };
  }


  // ---- Full cube state from a facelets report (standard URFDLB sticker layout, in the cube's own frame:
  // white U, red R, green F, yellow D, orange L, blue B)
  const CORNER_FACELETS = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
  const EDGE_FACELETS = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
  // Which face (0..5 = U R F D L B) shows on each of the 54 stickers
  function facelets(cp, co, ep, eo) {
    const f = Array.from({ length: 54 }, (_, i) => Math.floor(i / 9));
    for (let i = 0; i < 8; i++) for (let p = 0; p < 3; p++) f[CORNER_FACELETS[i][(p + co[i]) % 3]] = Math.floor(CORNER_FACELETS[cp[i]][p] / 9);
    for (let i = 0; i < 12; i++) for (let p = 0; p < 2; p++) f[EDGE_FACELETS[i][(p + eo[i]) % 2]] = Math.floor(EDGE_FACELETS[ep[i]][p] / 9);
    return f;
  }
  // Where each sticker sits: x right, y up, z front. Rows/columns as seen looking at the face in the standard net.
  function faceletGeometry(i) {
    const f = Math.floor(i / 9), r = Math.floor(i % 9 / 3), c = i % 3;
    switch (f) {
      case 0: return { pos: [c - 1, 1, r - 1], n: [0, 1, 0] };        // U, back row first
      case 1: return { pos: [1, 1 - r, 1 - c], n: [1, 0, 0] };        // R
      case 2: return { pos: [c - 1, 1 - r, 1], n: [0, 0, 1] };        // F
      case 3: return { pos: [c - 1, -1, 1 - r], n: [0, -1, 0] };      // D, front row first
      case 4: return { pos: [-1, 1 - r, c - 1], n: [-1, 0, 0] };      // L
      default: return { pos: [1 - c, 1 - r, -1], n: [0, 0, -1] };     // B
    }
  }

  root.GanCube = { SERVICE, facelets, faceletGeometry, NEWER_SERVICES, GEN4, CMD4, history4, parse4, release4, skipGap4, CMD, STATE, CIC_LIST, NAME_RE, MAC_RE, FACE_COLOR, REQ, AES_OK, normMac, macFromAdvert, makeCodec, parse, command, bits,
    _aes: { expandKey, encryptBlock, decryptBlock } };
})(typeof window !== 'undefined' ? window : globalThis);
